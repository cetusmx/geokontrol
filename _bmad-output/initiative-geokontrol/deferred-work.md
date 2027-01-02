- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/tickets/story-tripulacion-disponibilidad-y-publicacion-plan.md`
  summary: Alinear la descripción y la verificación del ticket 2.3 en `tickets.toml` con la historia refinada: los ayudantes se eligen al armar el viaje, no sobre un viaje ya guardado.
  evidence: `tickets.toml:74-75` decía «Con los catálogos de E09 y el viaje ya guardado, el supervisor asigna hasta cinco ayudantes» y «El supervisor asigna ayudantes a un viaje guardado», mientras `story-tripulacion-disponibilidad-y-publicacion.md:20,27` dice que se eligen en el armado y que corregir la tripulación de un viaje guardado es de la historia 5 (`E02-REQ-26`).
  resolved: 2026-12-10 — descripción y verificación de la fila 3 reescritas en `tickets.toml` con el armado como superficie y la línea `Verify` de la historia; nota de cierre en el plan de la 2.3.

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-catalogos-operativos/tickets/story-unidades-operadores-y-ayudantes-del-catalogo-plan.md`
  summary: Subir a 36px la altura mínima de los botones de fila y de las acciones secundarias de la consola de administración, como piden `DESIGN.md` y el `EXPERIENCE.md` del sistema.
  evidence: La pantalla nueva usa `min-h-[30px]` en `Editar`/`Desactivar`/`Reactivar`, `min-h-[34px]` en `Cancelar` y `min-h-[30px]` en `Reintentar`, mientras `DESIGN.md` («Botón primario y acento», 36px en web) y `EXPERIENCE.md` («Objetivos», 36px en botones y campos) fijan 36px. El patrón de 30px ya existía en `apps/web/src/pages/AdminUsersPage.tsx:280-298`, así que corregirlo solo en `E09` separaría dos pantallas del mismo módulo; corresponde a una pasada de consola completa.

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-catalogos-operativos/tickets/bug-el-parametro-reescribe-un-viaje-guardado-plan.md`
  summary: Al cancelar una de dos órdenes de la misma parada, el recálculo reenvía también el envío del pedido cancelado y puede mover el pin de la parada.
  evidence: `concludeCancellation` llama `shipmentsByStop(pre.rows)` sin excluir el pedido cancelado, mientras `ordersGroupedByShipment` sí lo excluye; `replaceTripStops` persiste `lat`, `lng` y `delivery_point_id` del primer envío resuelto, y el envío cancelado queda en `shipmentIds` sin fila en `trip_stop_orders`. Es anterior a 9.4 y no lo cubren las pruebas nuevas; requiere un caso con dos envíos en una parada.

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-catalogos-operativos/tickets/bug-el-parametro-reescribe-un-viaje-guardado-plan.md`
  summary: Alinear la `description` y el `verify` de `tickets.toml` para 9.4, y la verificación de la historia 9.3, con el criterio corregido: la conclusión sí crea una versión nueva de ruta.
  evidence: `tickets.toml` (fila 9.4) todavía dice «la ruta guardada gana una versión nueva y el ETA se mueve» y «sin versión nueva de ruta», y `story-parametros-del-despacho.md` pide «no modificar la ruta ni las horas». BUG-02/03 corregidos, el contrato de `conclude-cancellation` (AD-23) y las pruebas de 9.2 y 9.4 exigen `v2` con los minutos guardados.

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-catalogos-operativos/tickets/bug-el-parametro-reescribe-un-viaje-guardado-plan.md`
  summary: El evento `cancellation_concluded` registra `recalculation: 'v+1'` aunque el viaje se cancele sin insertar versión nueva.
  evidence: `recalculation` solo mira `trip.status === 'asignado' && remainingStops.length > 0` en `concludeCancellation`, pero la rama `willCancelTrip` borra las paradas y cancela el viaje sin `insertRouteVersion`. Es anterior a 9.4.

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-catalogos-operativos/tickets/bug-el-parametro-reescribe-un-viaje-guardado-plan.md`
  summary: El recálculo automático de una cancelación sigue el centro de distribución vigente; si cambia tras guardar el viaje, la ruta nueva se compone desde el centro nuevo.
  evidence: `preparePlan` lee `settings.center` de `loadDispatchSettings` en cada recálculo y el viaje no guarda su centro de origen. El ADR de 9.4 acota la regla al catálogo y a los dos parámetros del despacho, así que el centro queda fuera de su alcance.

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-catalogos-operativos/tickets/bug-el-parametro-reescribe-un-viaje-guardado-plan.md`
  summary: Un viaje `en_curso` que pierde su última parada por cancelaciones repetidas queda en curso con cero paradas.
  evidence: la rama `trip.status === 'en_curso'` de `concludeCancellation` borra la parada vacía sin chequear la forma ni cancelar el viaje; `willCancelTrip` solo se evalúa para `asignado`. Es anterior a 9.4.

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-catalogos-operativos/tickets/bug-el-parametro-reescribe-un-viaje-guardado-plan.md`
  summary: Tras una cancelación, `plan.stops[i].clientId` conserva la secuencia vieja mientras las aristas de la ruta usan la posición nueva.
  evidence: `planInputFromStop` deriva `stop-<sequence>` de la fila guardada y `composePlan` numera los nodos por posición. Los consumidores que unan paradas y aristas por `clientId` discrepan; `replaceTripStops` usa índices y hoy no lo nota. Es anterior a 9.4.

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-catalogos-operativos/tickets/bug-el-parametro-reescribe-un-viaje-guardado-plan.md`
  summary: Actualizar AD-27 en la espina de E02 para registrar que el recálculo automático de una cancelación reutiliza los `service_minutes` guardados y que el alta y el replan explícito leen el valor vigente.
  evidence: `arch-epic-agrupacion-y-asignacion.md` (AD-27) sigue diciendo que los minutos se congelan al armar y «nadie lo recalcula después», sin nombrar el recálculo de una cancelación; el ADR de 9.4 dice gobernarlo.

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-catalogos-operativos/tickets/bug-tripulacion-con-miembro-desactivado-sin-salida-plan.md`
  summary: El bloque de tripulación del armado muestra `Sin operador` y descarta los cambios de tripulación cuando el viaje tiene un miembro desactivado.
  evidence: `CrewBlock.tsx` siembra los ids desde el detalle y dibuja solo el catálogo activo; el valor del selector no coincide con ninguna opción y el guardado de paradas usa `updateTripStops`, que no envía tripulación. Es anterior a 9.5 y queda fuera del intent (la corrección del viaje).

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/tickets/story-ingesta-de-telemetria-con-traccar-plan.md`
  summary: El reenvío JSON de Traccar (reintentos ante 5xx y cabecera X-Internal-Token) no queda fijado en ningún artefacto del repositorio.
  evidence: Es configuración del panel de Traccar, no del compose (AD-40), y la tarea humana de la historia —fijar la versión, configurar el reenvío por túnel y congelar la captura— la cubre; el plan solo puede verificar el contrato de entrada, no los parámetros del panel.

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/tickets/story-ingesta-de-telemetria-con-traccar-plan.md`
  summary: Sustituir el fixture sintético de ingesta por la captura real del primer reenvío de un FMC130 y fijar en el despliegue la `TRACCAR_VERSION` verificada.
  evidence: `packages/telemetry/test/fixtures/traccar-forwarded-position.json` se construyó desde el DTO del contrato y su README dice que la captura real lo reemplaza; la historia se cerró en `done` el 2026-12-12 (decisión en su Notes) con esa tarea humana pendiente, y la sustitución solo puede ocurrir en la puerta Fase 1 de E07 (`hoja-de-instalacion.md`), cuando exista el equipo en sitio.

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/tickets/story-mapa-en-vivo-y-tablero-en-streaming-plan.md`
  summary: El flujo no puede expresar la desaparición de una unidad o un viaje: las proyecciones solo se agregan o actualizan y el cliente no poda las listas.
  evidence: `loadDeltas` filtra por `seq > cursor` y `useTelemetryStream` hace `upsert` por `unitId`/`id`; una unidad desactivada, un viaje que sale de `asignado`/`en_curso` o un viaje cerrado sigue en la lista del cliente hasta recargar. Hoy `/monitoreo` no pinta viajes, así que el efecto visible es solo el de la unidad desactivada; la poda y un evento de remoción pertenecen a la historia 5.4, que es la que pinta viajes.

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/tickets/story-mapa-en-vivo-y-tablero-en-streaming-plan.md`
  summary: `alerts` no tiene `updated_at`, ni `CHECK` que ligue `status = 'resuelta'` con `resolved_at`/`resolved_by`, ni columna `resolution`; `geofences.updated_at` nunca se mantiene.
  evidence: La migración `202612110004_telemetry_geofences_alerts.sql` crea la tabla con `seq` y los campos de resolución, pero la forma de la resolución (`atendido`/`falso_positivo` → `resuelta`/`descartada`) y la garantía de autor son de `E05-REQ-36`, historia 5.3; añadir el `CHECK` y la columna ahora inventaría la semántica antes de que exista su escritor.

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/tickets/story-mapa-en-vivo-y-tablero-en-streaming-plan.md`
  summary: Revisar la serialización de la ingesta por la fila única de `telemetry_stream_seq` cuando se mida el host.
  evidence: `nextSeq` toma el contador con `UPDATE ... RETURNING`, que mantiene el bloqueo hasta el commit, así que todas las transacciones de ingesta se ordenan por esa fila. `AD-32` lo acepta explícitamente para «menos de un punto por segundo»; la medición A-6 (catorce días de búfer con cuarenta equipos simulados) dirá si el supuesto se sostiene o si el número debe asignarse por unidad o al final de la transacción.

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/tickets/story-mapa-en-vivo-y-tablero-en-streaming-plan.md`
  summary: `peekSession` duplica la regla de sesión de `authenticateAndSlideSession` y el plugin repite los checks de rol y contraseña en la rama `session_peek`.
  evidence: `apps/api/src/auth/session.ts` reimplementa el join, la revocación y el cálculo de expiración sin *sliding*, y `auth/plugin.ts` copia el bloque de `must_change_password` y roles. Cualquier regla nueva de sesión hay que añadirla dos veces, y nada lo exige; conviene extraer `loadSession`/`validateSession` cuando cambien las reglas de autenticación, no como parte de esta historia.

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/tickets/story-mapa-en-vivo-y-tablero-en-streaming-plan.md`
  summary: La tabla de unidades y los contadores de `/monitoreo` no tienen `caption`/`scope`, región viva ni `role` en los marcadores SVG.
  evidence: `MonitoreoPage.tsx` pinta una tabla sin `caption` y contadores en `span` sin `aria-live`, y `PlanMap.tsx` deja `aria-label` sobre un `<g>` sin `role`; `DESIGN.md` exige que el color no sea la única señal y el estado de la flota solo se anuncia visualmente. Es pulido de accesibilidad de la pantalla, que aún no tiene diseño de épica.

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/tickets/story-mapa-en-vivo-y-tablero-en-streaming-plan.md`
  summary: El cursor `Last-Event-ID`/`since` del flujo se valida y se descarta; conviene simplificar el contrato o darle un uso explícito.
  evidence: El manejador rechaza un cursor que no sea entero no negativo pero siempre abre en `snapshot.seq`, porque el `snapshot` es la verdad completa y no se pierde estado (`E05-REQ-23`); el comportamiento es correcto, pero el parseo y su error 400 sugieren una reanudación que no ocurre. Se resuelve al definir si el cliente podrá pedir un rango explícito.

- source_plan: `_bmad-output/initiative-geokontrol/plan-5-2-correcciones-de-revision.md`
  summary: La historia 5.3 debe garantizar el corralón desde `company_settings.dist_center_lat/lng` antes de evaluarlo, o declararlo ausente.
  evidence: Tras la corrección del 2026-12-12, `corralonConfigured` se lee solo de `geofences` (`kind = 'corralon' AND is_active`). La siembra de la migración `202612110004` solo cubre instalaciones cuyo centro ya existía al migrar; una instalación que configure el centro después no tiene fila y la historia 5.3 no evaluaría corralón (`E05-REQ-39`), aunque el estado lo declare correctamente como ausente.

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/tickets/story-geocercas-arranque-y-alertas-plan.md`
  summary: Enmendar `AD-34` para registrar que el ingestor escribe `trip_live.next_stop_id` y `seq`, y que el ETA vivo sigue siendo de `apps/api`.
  evidence: `E05-REQ-30` pide avanzar la parada siguiente en `trip_live`, y eso no depende de OSRM; `AD-34` y el contrato dicen que solo `apps/api` escribe `trip_live` y que el barrido no lo hace. La historia 5.3 escribe únicamente `next_stop_id` y el `seq` del flujo desde api y worker, y deja `eta_at`, `delay_minutes`, `distance_remaining_m`, `coverage_ratio` y `computed_at` para la 5.4; el desvío debe quedar escrito en la decisión para que nadie lo lea como error.

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/tickets/story-geocercas-arranque-y-alertas-plan.md`
  summary: La escritura de `company_settings` que la épica atribuye a `202612110005_trip_verdicts` se adelanta a `202612110006_telemetry_settings` y la 5.5 debe encontrarla hecha.
  evidence: El contrato (`contract.yaml`, `tables_created_by_this_epic`) lista los seis parámetros en la migración del veredicto, pero la historia 5.3 necesita ancho del corredor, radio de parada, hora esperada y tolerancia del corralón; el archivo `202612110005` real es el índice del corralón. La 5.5 solo añadirá `verdict_min_coverage` y `verdict_reconciliation_hours`.

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/tickets/story-geocercas-arranque-y-alertas-plan.md`
  summary: Limpiar las filas de `unit_geofence_state` de paradas y corredores de viajes cerrados, y registrar la `salida` de una parada cuando el viaje se cierra con la unidad aún dentro.
  evidence: La evaluación de salidas se acotó a las paradas del viaje abierto, pero las filas `parada:<id>` y `corredor:<trip>:<v>` de viajes cerrados no se borran, y una parada de un viaje que se cierra con la unidad dentro nunca recibe su `salida` (`E05-REQ-26` se cumple mientras el viaje está abierto). La limpieza y ese último cruce pertenecen al cierre de la historia 5.5, que es la dueña del ciclo del viaje.

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/tickets/story-geocercas-arranque-y-alertas-plan.md`
  summary: Evaluar un criterio de «unidad esperada» en el aviso nocturno y recuperar la noche que el worker no pudo evaluar.
  evidence: El chequeo horario cubre toda unidad activa (deliberado, es el denominador de `KR-3.2`) pero no distingue una unidad en taller o de vacaciones, y si el worker está caído entre la hora límite y la medianoche esa noche no se evalúa después. Requiere una noción de unidad operativa del día y una pasada por la fecha anterior sin alerta.

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/tickets/story-geocercas-arranque-y-alertas-plan.md`
  summary: Una parada saltada congela `next_stop_id` y su demora nunca se resuelve por un camino automático.
  evidence: La evaluación solo mira la parada viva de `trip_live.next_stop_id`; si la unidad nunca entra a su radio y sigue, las paradas posteriores no se evalúan y la demora de la saltada queda activa. No hay «saltar parada» en el alcance de la 5.3; corresponde a la jornada y el viaje en vivo (5.4) o al cierre (5.5).

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/tickets/story-geocercas-arranque-y-alertas-plan.md`
  summary: Añadir la prueba del fallo del arranque en el push de telemetría (punto confirmado, transición de E02 fallida y respuesta 200).
  evidence: El `try/catch` que protege el punto ya confirmado solo se ejerce en el camino feliz; el worker tiene su equivalente (`keeps the point when the internal call fails`) y el api no. Se cubre cuando exista la recuperación de arranques pendientes, que es el camino que compensa el fallo.

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/tickets/story-geocercas-arranque-y-alertas-plan.md`
  summary: El arquitecto debe fijar si `telemetry_corridor_width_m` es ancho total o distancia máxima a la polilínea.
  evidence: `AD-35` y el contrato definen la salida como `distancia a la polilínea ≤ telemetry_corridor_width_m`, y el valor adoptado es 500 m; leerlo como ancho total deja un corredor de 1 000 m y cambiaría la sensibilidad de `salida_de_corredor` sin tocar código. La decisión debe quedar escrita antes de ajustar el parámetro con datos reales.
  resolved: 2026-12-17 — E08 `AD-61` fija que `telemetry_corridor_width_m` es la distancia máxima a la polilínea (`distanceToPolylineMeters(point, geometry) <= width`), la misma lectura que el código de E05; la evaluación histórica del corredor de E08 reutiliza esa regla y la histéresis de 2 puntos o 5 minutos.

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/tickets/story-geocercas-arranque-y-alertas-plan.md`
  summary: La lista de alertas expone un cursor `since` sin devolver el cursor siguiente en la respuesta.
  evidence: El contrato de `GET /telemetry/alerts` devuelve `{ items, counts }` y acepta `since` y `limit`; con más alertas que el límite, el cliente no tiene un cursor explícito y el tablero no pagina (usa el flujo). Añadir `nextSeq` o retirar `limit` es un cambio de contrato, no de esta historia.

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/tickets/story-geocercas-arranque-y-alertas-plan.md`
  summary: El arranque por salida queda apagado si `INTERNAL_API_TOKEN` está vacío y solo un log del worker lo dice.
  evidence: `.env.example` trae el token vacío y `createStartTripNotifierFromEnv` devuelve `null`; la costura interna también responde 401 sin él. Declararlo como capacidad ausente en el estado de ingesta (como `corralonConfigured`) es un cambio de contrato; mientras tanto, el despliegue debe documentar el token como obligatorio para `E05-REQ-38`.

- source_plan: `_bmad-output/initiative-geokontrol/plan-5-3-correcciones-de-revision.md`
  summary: Serializar por unidad la evaluación de geocercas para que dos evaluaciones concurrentes del mismo cruce no dupliquen evidencia ni señales de arranque.
  evidence: `evaluateGeofences` lee `unit_geofence_state` sin bloqueo y guarda con last-writer-wins; api y worker pueden evaluar la misma unidad a la vez (el barrido solo evalúa puntos que avanzan la posición viva, así que la ventana es angosta, pero existe). Anclar la salida a `since` no lo resolvía (con `wasInside` verdadero, `since` es la hora del punto) y se revirtió; la corrección real es un `pg_advisory_xact_lock(hashtext(unit_id))` tomado antes del contador del flujo para no invertir el orden de bloqueo con `AD-32`.

- source_plan: `_bmad-output/initiative-geokontrol/plan-5-3-correcciones-de-revision.md`
  summary: El `ON DELETE SET NULL` de `trip_live.next_stop_id` cambia una proyección sin tomar `seq`.
  evidence: La llave blanda deja la proyección sin parada dentro de la transacción de E02, pero nadie incrementa `telemetry_stream_seq`; un lector del flujo seguiría mostrando la parada borrada hasta otra escritura. Hoy no se nota porque `loadTrips` filtra viajes activos y el viaje cancelado sale del conjunto; la semántica de remociones del flujo se difirió a la 5.4/5.5.

- source_plan: `_bmad-output/initiative-geokontrol/plan-5-3-correcciones-de-revision.md`
  summary: Mover la prueba de `runCorralonCheck` contra PostgreSQL al paquete `worker` (o a un paquete compartido) en vez de importar su código desde la suite de `api`.
  evidence: `apps/api/test/api.integration.test.ts` importa `../../worker/src/daily.js`; el `tsconfig` de `api` solo incluye `src`, así que el trabajo nocturno se edita sin typecheck del API y la suite depende del árbol de `worker` en CI. Funciona hoy porque vitest resuelve la ruta, pero cruza la frontera de apps sin dependencia declarada; la prueba real ya existe y solo cambia de casa.

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/tickets/story-jornada-de-la-unidad-y-viaje-en-vivo-plan.md`
  summary: Calcular el ETA vivo al empujar un evento `trip` por el flujo, no solo al servir `GET /telemetry/trips/:id/live`.
  evidence: `AD-34` nombra ambos caminos, pero el poll del flujo no tiene cliente de OSRM y calcular ahí bloquearía el lector; la tarjeta del viaje lo calcula al abrirse y cada minuto. Un consumidor que solo escuche el flujo ve `etaAt`, `delayMinutes` y `computedAt` nulos hasta que la pantalla pida el vivo; si se quiere ETA en el flujo, debe ser un cálculo asíncrono con su propia cuota y no dentro del poll.

- source_plan: `_bmad-output/initiative-geokontrol/plan-5-2-correcciones-de-revision.md`
  summary: Los timeouts de prueba de `apps/api` y `apps/web` quedaron globales en 30 s por la lentitud de la máquina, con `asyncUtilTimeout` de 5 s en la web.
  evidence: `apps/api/vitest.config.ts` y `apps/web/vitest.config.ts` subieron el `testTimeout` y `apps/web/test/setup.ts` el `asyncUtilTimeout`; los fallos observados fueron timeouts del mostrador bajo carga, no aserciones. Conviene moverlos a los `describe` que los necesitan y corregir los comentarios, que aún hablan de 15 s.

- source_plan: `_bmad-output/initiative-geokontrol/plan-5-4-correcciones-de-revision.md`
  summary: El flujo SSE sigue sin poder expresar la desaparición de un viaje o de una unidad; el panel ya reacciona, pero la lista del cliente no se poda.
  evidence: La 5.4 corrigió el lado del panel: `/monitoreo` relee la jornada cuando el flujo deja de publicar un viaje observado, la tarjeta toma el estado de `/live` y oculta las métricas fuera de curso. `useTelemetryStream` sigue haciendo `upsert` por `unitId`/`id` y el `snapshot` reemplaza la lista, así que un viaje cerrado que el servidor deja de publicar solo desaparece por la relectura de la jornada, y una unidad dada de baja espera a la reconciliación de un minuto. Un evento de remoción con `seq` y la poda explícita siguen pendientes.

- source_plan: `_bmad-output/initiative-geokontrol/plan-5-4-correcciones-de-revision.md`
  summary: Una parada saltada congela `next_stop_id` y su demora nunca se resuelve; la 5.4 no incluyó «saltar parada».
  evidence: La evaluación de geocercas solo mira la parada viva de `trip_live.next_stop_id`; si la unidad nunca entra a su radio y sigue, las paradas posteriores no se evalúan y la demora de la saltada queda activa. La entrada de la 5.3 lo difería a la jornada y el viaje en vivo o al cierre; esta pasada no añadió el salto, así que la decisión y el camino automático pertenecen a la 5.5.

- source_plan: `_bmad-output/initiative-geokontrol/plan-5-4-correcciones-de-revision.md`
  summary: La guarda de concurrencia del ETA vivo es por instancia; dos procesos de `api` con el mismo viaje todavía pueden llamar a OSRM dos veces.
  evidence: `inFlightByTrip` es un `Map` en memoria de `apps/api` y `AD-11` admite varios procesos sobre la misma base; la escritura condicional sigue evitando pisar la foto, pero no el cálculo duplicado. Si se necesita una sola llamada a OSRM con varias réplicas, el candado tendría que vivir en base (`pg_try_advisory_lock` por viaje) o en un presupuesto de cálculo compartido.




- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/tickets/story-cierre-del-viaje-y-veredicto-plan.md`
  summary: Registrar en el contrato de E05 el endpoint `POST /api/v1/dispatch/trips/:id/exclude` y el efecto `excluido` de la cancelación de E02.
  evidence: El contrato (`contract.yaml`, grupo `cierre`) solo declara `POST /dispatch/trips/:id/close`; la exclusión manual del veredicto (`E05-REQ-57`) se implementó como `POST /api/v1/dispatch/trips/:id/exclude` (supervisor, solo `cerrado`, motivo obligatorio, `409 TRIP_NOT_EXCLUDABLE`) y `cancelTrip`/`concludeCancellation` de E02 escriben `excluido` con razón `cancelado` y autor nulo. El desvío lo autoriza el plan de la historia; el contrato debe reflejarlo para que E06 no lo lea como una ruta inventada.

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/tickets/story-cierre-del-viaje-y-veredicto-plan.md`
  summary: La migración del veredicto es `202612110010_trip_verdicts.sql`; el contrato sigue diciendo `202612110005`.
  evidence: `202612110005` es el índice del corralón y los parámetros del seguimiento se adelantaron a `202612110006` (ya registrado para la 5.3). La historia 5.5 añadió `trip_verdicts`, `trips.closed_by/close_source/trips_close_coherent` y las dos columnas del veredicto en la `010`, aplicada y verificada sobre PostgreSQL 18. El índice `trips (unit_id, started_at)` y el parcial `trips (closed_at)` son adiciones de esta historia al esquema del contrato.

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/tickets/story-cierre-del-viaje-y-veredicto-plan.md`
  summary: La limpieza de `unit_geofence_state` de paradas y corredores de un viaje cerrado sigue pendiente; la 5.5 no la incluyó.
  evidence: La 5.3 difirió al cierre el borrado de las filas `parada:<id>` y `corredor:<trip>:<v>` de viajes cerrados y el registro de la `salida` de una parada cuando el viaje se cierra con la unidad dentro. El plan de la 5.5 no la lista entre sus tareas y la historia se implementó tal cual: `closeTrip` no toca `unit_geofence_state`, así que esas filas se conservan (es estado de trabajo, no evidencia) y una parada del viaje cerrado nunca recibe su `salida`.

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/tickets/story-cierre-del-viaje-y-veredicto-plan.md`
  summary: El cierre resuelve `cierre_sugerido` y `viaje_sin_cerrar` pero deja activas las alertas de `demora` y `salida_de_corredor` del viaje.
  evidence: `closeTrip` resuelve solo las llaves de la compuerta del regreso y abre `envios_abiertos`; una `demora` de una parada que nunca se visitó queda `activa` después del cierre y solo se cierra a mano. El diseño no pide resolverla al cerrar, pero deja el tablero con avisos de un viaje que ya terminó.

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/tickets/story-cierre-del-viaje-y-veredicto-plan.md`
  summary: El recálculo del veredicto tras un punto atrasado corre una vez por punto aceptado, también para puntos que no caen en ningún viaje cerrado.
  evidence: El push de `apps/api` y el barrido del `worker` llaman `recalculateVerdictsForPoint` después de confirmar **cualquier** punto aceptado, y la consulta recorre los viajes cerrados de la unidad en su ventana. En una unidad con muchos viajes cerrados sin congelar (hasta 72 h) eso es una consulta por punto; el índice `trips (unit_id, started_at)` la sostiene, pero conviene acotarla al punto atrasado cuando se mida la ingesta real.
- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/tickets/story-cierre-del-viaje-y-veredicto-plan.md`
  summary: Un punto atrasado que es el regreso no produce la evidencia de entrada al corralón y, con ello, el viaje no se cierra ni lo recupera el trabajo horario.
  evidence: `packages/telemetry/src/normalize.ts` solo evalúa las geocercas del punto que avanza la posición viva (`if (advanced)`), herencia de la 5.3; un teléfono que sincroniza su regreso después de un punto más nuevo del localizador nunca escribe la fila `entrada` de corralón. El cierre automático y `runPendingCloseCheck` se apoyan en `geofence_events`, así que ninguno de los dos puede cerrar el viaje. El escenario offline de la épica exige resolverlo: evaluar el corralón también para puntos aceptados que no avanzan, o registrar la entrada sin abrir alertas.
  resolved: 2026-12-14 — decisión del dueño (H-32, opción B): se resuelve con el ticket `_bmad-output/backlog/story-evidencia-de-corralon-desde-punto-atrasado.md`, que evalúa solo el corralón para el punto atrasado y deriva la permanencia de los puntos guardados, sin alertas ni estado.

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/tickets/story-cierre-del-viaje-y-veredicto-plan.md`
  summary: El recálculo del veredicto por punto relee todos los `telemetry_points` del viaje y vuelve a clasificar la fuente en cada llamada, además de la consulta por punto ya registrada.
  evidence: `recalculateVerdictsForPoint` se ejecuta tras confirmar cualquier punto aceptado y llama `evaluateTripVerdict` por cada viaje cerrado no congelado de la unidad, que a su vez trae el intervalo completo y clasifica el lote. Con n puntos el coste crece al cuadrado dentro del viaje y el push paga la latencia.

- source_plan: `_bmad-output/backlog/story-cierre-automatico-exige-salida-plan.md`
  summary: El contrato de E05 y la AC de E05-REQ-51 siguen describiendo el cierre automático como entrada sostenida, sin exigir la salida del corralón.
  evidence: `contract.yaml:372-377` declara el disparador sin la `salida` que la compuerta exige desde la 5.3; es deriva previa a este ticket y `REQ-06` prohíbe tocar el contrato público. La reconciliación corresponde a `_bmad-output/backlog/story-reconciliar-contrato-del-seguimiento.md`, que ya declara el `contract.yaml` de E05 como su contexto.

- source_plan: `_bmad-output/backlog/story-corralon-y-parametros-del-seguimiento.md`
  summary: Épica de multi-corralón: soportar varias geocercas de corralón activas y decidir de qué corralón vuelve cada viaje.
  evidence: hoy `hasCorralonExit` (`packages/telemetry/src/geofences.ts`) filtra por `geofence_kind = 'corralon'` sin distinguir la llave, y el viaje solo conoce el centro de distribución. El esquema ya admite varias filas `corralon` pero **solo una activa**, por el índice parcial `geofences_active_corralon_uidx` de la migración `202612110005`; habilitar varias activas exige cambiar ese índice, anclar el predicado por `geofence_key` y decidir de qué corralón vuelve cada viaje. Decisión del dueño del 2026-12-13: v1 queda en un solo corralón activo y la épica futura levanta el límite junto con el modelo por depósito.

- source_plan: `_bmad-output/backlog/story-cierre-automatico-exige-salida-plan.md`
  summary: Separar «la unidad nunca salió» de «salió, pero la salida cae fuera de la ventana» en la recuperación del cierre.
  evidence: `hasCorralonExit` devuelve la evidencia usada o `null`, sin decir por qué no encontró nada; `runPendingCloseCheck` usa el mismo `reason: 'no_exit'` para el viaje que nunca salió y para el que sí salió pero ninguna salida prueba la ausencia (fuera de `[started_at − 1 s, entrada]` y de la ventana de la ausencia vigente: la última salida antes de `started_at + 1 s` con una `entrada` intermedia). Separarlo exige que el predicado reporte el motivo del fallo o una consulta de diagnóstico adicional en el trabajo.

- source_plan: `_bmad-output/backlog/story-cierre-automatico-exige-salida-plan.md`
  summary: Deduplicar por viaje y día el log de `no_exit` de la recuperación horaria.
  evidence: un viaje que quedó abierto sin salida sigue siendo candidato en cada corrida (`runPendingCloseCheck` no escribe estado) y emite `telemetry_pending_close_skipped` con `reason: 'no_exit'` cada hora; el aviso `viaje_sin_cerrar` ya está deduplicado por `viaje_sin_cerrar:<tripId>`, pero el log no, y con varias unidades atascadas desplaza los `telemetry_pending_close_failed` que sí requieren atención.

- source_plan: `_bmad-output/backlog/story-cierre-automatico-exige-salida-plan.md`
  summary: Desglosar los motivos restantes de `skippedTrips` en el resumen del cierre automático.
  evidence: `skippedNoExit` ya separa la salida ausente, pero `telemetry_pending_close_finished` publica `skippedTrips` como el agregado de `not_in_progress`, `already_closed` y `before_start`/`future_point`; el motivo individual solo vive en el log por viaje, así que una métrica sobre el agregado no puede separar un viaje asignado de una carrera de cierre.

- source_plan: `_bmad-output/backlog/story-cierre-automatico-arranque-tardio-plan.md`
  summary: Acotar la búsqueda de la ausencia vigente en `hasCorralonExit` para que no recorra toda la historia de la unidad.
  evidence: el ramo B no tiene borde inferior (`origin_time <= started_at + 1 s`) y el índice disponible es `(unit_id, origin_time)`; cada evaluación —por punto dentro del corralón en la compuerta y por candidato en la recuperación, con la fila del viaje bloqueada— recorre las filas de la unidad y ejecuta un `NOT EXISTS` por cada `salida` histórica. Un tope de antigüedad o un índice que cubra `geofence_kind`/`event` lo acota; este ticket no lo toca porque no puede cambiar el esquema.

- source_plan: `_bmad-output/backlog/story-cierre-automatico-arranque-tardio-plan.md`
  summary: La evidencia de `entrada` se escribe al completar la permanencia de cinco minutos, así que una vuelta al patio minutos antes de un arranque manual queda registrada después de `started_at + 1 s` y la ausencia vigente puede aceptar la salida del viaje anterior.
  evidence: `evaluateCorralon` inserta la fila `entrada` con la hora del punto que completa la histéresis (`GEOFENCE_HYSTERESIS_MINUTES = 5`), no con el inicio de la estancia; la regla de `REQ-02` compara contra la hora de la fila. Con la unidad de vuelta a las 09:58, el arranque manual a las 10:00 y la fila `entrada` a las 10:03, el `NOT EXISTS` de la candidata B no ve la entrada intermedia y acepta una `salida` de las 08:00. Se resuelve mirando el `since` de `unit_geofence_state` o ampliando la cota por la histéresis; decide el dueño porque cambia la regla acordada.

- source_plan: `_bmad-output/backlog/story-cierre-ausencia-con-histeteresis-plan.md`
  summary: La ventana de histéresis supone que la fila `entrada` se completa dentro de los cinco minutos; con una cadencia de reporte más dispersa la fila cae después de `started_at + 5 min` y la salida vieja vuelve a pasar.
  evidence: `evaluateCorralon` exige dos puntos y cinco minutos desde `since` y fecha la fila con el punto que completa la condición; si el siguiente punto tarda más de la histéresis (dispositivo intermitente o cadencia de 300 s), una vuelta dos minutos antes del arranque puede escribir la entrada después de `started_at + 5 min`. La regla acordada usa la cota por fila; la alternativa sería leer el `since` de `unit_geofence_state`.

- source_plan: `_bmad-output/backlog/story-cierre-ausencia-con-histeteresis-plan.md`
  summary: Un regreso con un solo punto dentro del radio no escribe fila `entrada`, así que la histéresis no puede bloquear la salida del viaje anterior.
  evidence: la fila `entrada` del corralón exige `evidence_count >= 2` además de los cinco minutos; si el localizador se apaga al volver al patio, no hay fila y la candidata B acepta la salida vieja. Es una limitación de la evidencia previa a este ticket; cubrirla exige cambiar la histéresis de entrada o registrar la estancia con un punto.

- source_plan: `_bmad-output/backlog/story-corralon-y-parametros-del-seguimiento-plan.md`
  summary: Control de concurrencia optimista en `PUT /api/v1/admin/seguimiento/parametros`: hoy gana el último guardado y el primero se pierde sin aviso.
  evidence: el `UPSERT` de `apps/api/src/admin/tracking-settings-routes.ts` no lee la fila antes ni compara `telemetry_settings_updated_at` con la versión que la pantalla leyó; dos administradores que editan a la vez se pisan en silencio. Se difiere porque el ticket no pide etiqueta de versión ni `409`, y añadirla cambia el contrato de la ruta y la forma del `GET /admin/seguimiento`.

- source_plan: `_bmad-output/backlog/story-corralon-y-parametros-del-seguimiento-plan.md`
  summary: Deriva del contrato `contract.yaml` y del ticket de E05 frente a lo entregado: la migración aditiva (`telemetry_settings_updated_by/at`, `geofences.updated_by`), las rutas `/api/v1/admin/seguimiento*` y el texto «cinco parámetros» del ticket (son seis desde `AD-39`).
  evidence: `arch-epic-seguimiento-en-vivo/contract.yaml` describe las columnas de `company_settings` sin el par de auditoría y no conoce las rutas de administración del corralón; `story-corralon-y-parametros-del-seguimiento.md` dice «cinco parámetros» en su Description. Pertenecen a `story-reconciliar-contrato-del-seguimiento.md`, que reconcilia el contrato y el ticket con el diseño y lo construido.

- source_plan: `_bmad-output/backlog/story-corralon-y-parametros-del-seguimiento-plan.md`
  summary: El `CHECK` de `company_settings.verdict_min_coverage` admite `0` y la API lo rechaza; la tarjeta no pinta el efectivo `0,80` de un `0` heredado.
  evidence: la migración `202612110006` declara `CHECK (verdict_min_coverage BETWEEN 0 AND 1)`, mientras `UpdateTrackingSettingsRequestSchema` exige `>= 0.0001` porque `packages/telemetry/src/verdict.ts` interpreta `<= 0` como `0,80`. Un valor `0` solo puede entrar por SQL directo hoy, así que se aceptó cerrar sin la pista en pantalla; alinear el `CHECK` a `> 0` y decidir si la lectura muestra el efectivo es trabajo de una migración futura.

- source_plan: `_bmad-output/backlog/story-refactor-geocercas-por-responsabilidad-plan.md`
  summary: Dividir `packages/telemetry/test/geofences.test.ts` por responsabilidad.
  evidence: el plan deja opcional partir la suite de 1,769 líneas; el refactor solo separó los módulos de producción en `packages/telemetry/src/geofences/` y conservó la suite intacta para mantener los 159 casos de telemetría sin cambios. La suite sigue mezclando corralón, compuerta, corredor, paradas, demora y arranque en un solo archivo.

- source_plan: `_bmad-output/backlog/story-refactor-trabajos-del-worker-por-archivo-plan.md`
  summary: Dividir las suites de pruebas del worker (`daily.test.ts` y `closing-jobs.test.ts`) por trabajo, en espejo de `apps/worker/src/jobs/`.
  evidence: el refactor dejó un archivo de producción por trabajo en `apps/worker/src/jobs/`, pero las pruebas siguen agrupadas en dos archivos de 658 y 937 líneas que importan `../src/daily.js` a propósito para no cambiar sus imports ni los dobles por coincidencia de SQL; el ticket no pidió partir la suite y conservar los 60 casos intactos mantiene el foco del cambio.

- source_plan: `_bmad-output/backlog/story-refactor-jornada-por-fuente-plan.md`
  summary: Dividir `apps/api/test/telemetry-journey.test.ts` por responsabilidad (jornada, trayectoria, viaje en vivo) en espejo de `apps/api/src/telemetry/journey/`.
  evidence: el refactor dejó un módulo por fuente en producción y conservó la suite de 1 900+ líneas con sus imports y el doble de `Pool` intactos para no cambiar aserciones ni romper el reconocimiento por SQL; partirla es trabajo posterior opcional.

- source_plan: `_bmad-output/backlog/story-refactor-jornada-por-fuente-plan.md`
  summary: Unificar los helpers `iso` y `toNumber` que H-21 dejó repetidos entre `apps/api/src/telemetry/journey/compartido.ts` y `apps/api/src/telemetry/live-queries.ts` (y revisar otros lectores de telemetría).
  evidence: el refactor de la jornada conserva las copias locales para no tocar `live-queries.ts` ni ampliar la superficie de `journey.ts`, manteniendo el movimiento mecánico; extraerlos a un soporte común cambia imports fuera del alcance de este ticket.

- source_plan: `_bmad-output/backlog/story-refactor-lector-unico-de-ajustes-plan.md`
  summary: Hallazgos fuera de alcance del lector único: defaults duplicados, carga repetida en bucles, carrera entre dos lecturas y respaldo silencioso.
  evidence: quedaron sin tocar para no cambiar contrato, esquema ni administración. (1) Los defaults de los seis parámetros viven a la vez en `packages/telemetry/src/settings.ts` (`DEFAULTS`), `@geokontrol/core` y `apps/api/src/admin/tracking-settings-routes.ts` (`DEFAULTS`): pueden derivar. (2) `verdict.ts` llama al lector en cada viaje dentro de bucles (`evaluateTripVerdict` y `excludeTripVerdict`): una consulta a `company_settings` por viaje cerrado. (3) Dos lecturas consecutivas en la misma operación pueden ver valores distintos si alguien guarda entre medio. (4) Un valor guardado inválido cae al default sin registrar el evento: la corrupción es silenciosa. La normalización del admin y su `CHECK` ya tienen entrada propia.

- source_plan: `_bmad-output/backlog/story-refactor-pantalla-monitoreo-por-panel-plan.md`
  summary: Aplicar el diseño de épica de `/monitoreo` cuando exista; este ticket solo partió la pantalla en paneles sin rediseñarla.
  evidence: el ticket prohíbe rediseñar `/monitoreo` o inventar el diseño de épica que sigue sin existir; el refactor conservó textos, clases, estilos, estados y comportamiento, así que el diseño de épica y la revisión visual en navegador quedan para otro trabajo.

- source_plan: `_bmad-output/backlog/story-refactor-pantalla-monitoreo-por-panel-plan.md`
  summary: Dividir `apps/web/test/monitoreo.test.tsx` por panel o flujo, en espejo de `apps/web/src/pages/monitoreo/`.
  evidence: la suite de 1,715 líneas se conservó intacta porque `REQ-04` prohíbe reescribir sus aserciones y mantener los 196 casos sin cambios preserva la garantía de paridad; partirla es trabajo posterior opcional.

- source_plan: `_bmad-output/backlog/story-refactor-suite-de-api-por-area-plan.md`
  summary: Dividir las demás suites de integración de la API que quedaron fuera de `api.integration.test.ts` y unificar los helpers locales que siguen por área.
  evidence: el ticket prohíbe tocar las otras suites (`dispatch-trips.test.ts`, `orders.test.ts`, `admin-catalogs.test.ts`, `telemetry-*.test.ts`) y solo reparte las 90 pruebas del archivo viejo; los helpers `forwarded`/`push` y la preparación de usuarios por área permanecen locales en los archivos de E05 y E09, y `dispatch-trips.test.ts` sigue siendo el archivo de pruebas más grande de la API.

- source_plan: `_bmad-output/backlog/story-evidencia-de-corralon-desde-punto-atrasado-plan.md`
  summary: Una estancia del corralón iniciada por un punto normal puede quedar con dos filas `entrada` si después llega un lote atrasado que completa la permanencia antes de `unit_geofence_state.since` y luego otro punto que avanza.
  evidence: la evidencia atrasada no lee `unit_geofence_state` (regla del ticket) y la rama normal conserva su `alreadyEntered` con `origin_time >= since`; si la entrada atrasada queda fechada antes de ese `since`, el siguiente punto normal no la ve y escribe otra fila para la misma estancia. Resolverlo exige coordinar ambos caminos o cambiar el estado de la geocerca, fuera del alcance de este ticket.

- source_plan: `_bmad-output/backlog/story-evidencia-de-corralon-desde-punto-atrasado-plan.md`
  summary: `recordCorralonEntryFromHistory` lee la historia completa de puntos de la unidad en cada punto atrasado dentro del corralón.
  evidence: la consulta de `packages/telemetry/src/geofences/corralon.ts` es `SELECT id, source, origin_time, lat, lng, valid FROM telemetry_points WHERE unit_id =  ORDER BY origin_time ASC` sin ventana de tiempo; con meses de historia y particiones mensuales eso barre todas las particiones de la unidad por cada punto atrasado que cae en el radio (los atrasados suelen llegar en lote). Acotar la ventana a la estancia —desde el último punto fuera del radio o `origin_time − histéresis`— mantiene el resultado y usa el índice `(unit_id, origin_time)`. No bloquea la historia; quedó fuera del alcance de la revisión.

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-combustible/arch-epic-combustible/arch-epic-combustible.md`
  summary: Enmiendas propuestas a la espina de arquitectura y nota obsoleta del contrato de E02 por la épica de combustible (E04).
  evidence: el diseño de E04 propone, sin editar la espina: sumar E04 a Binds de AD-6; cambiar el dueño de la fila «Veredicto de continuidad por viaje» del Contract Index a E04, E05, E06; registrar en AD-25 la columna units.fuel_reference_l100km y su auditoría administrada por la API de E04; añadir filas nuevas de cargas/tramos/atribución, foto y referencia; anotar AD-11/AD-13 que el worker dispara el cálculo por costura interna propia; y corregir la nota `reserved_for_other_epics` del contract.yaml de E02 que aún menciona odómetro y captura sobre la parada de gasolinera. Ninguna cambia comportamiento ni contrato de E02/E05/E09.
  resolved: 2026-12-15 — aplicado en `arch-spine-geokontrol.md` (y su `arch-spine-geokontrol.html` sincronizado): AD-6 con Binds E04/E05/E06/E08, radar de acoplamientos con E04, fila del veredicto con dueño E04/E05/E06 y ruta a E04, fila de catálogos con `units.fuel_reference_l100km` y auditoría, filas nuevas de cargas/tramos/atribución, foto y referencia, y notas de proceso en AD-11/AD-13; nota `reserved_for_other_epics` de E02 corregida a E04-OQ-02 (sin odómetro) y E04-OQ-04 (captura independiente) sin cambiar su comportamiento.

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-combustible/ux-epic-combustible/ux-epic-combustible.md`
  summary: Huecos del contrato de E04 reportados por UX: unidades inactivas para filtros históricos, correctedByName y tripNumber en listados, frozenAt en FuelSegmentRef y campo de referencia aún aparcado en km/L en E09.
  evidence: el contrato de `arch-epic-combustible` no expone el listado de unidades inactivas para filtros históricos, ni `correctedByName` en la lista de cargas, ni `tripNumber` en los motivos de la lista de tramos, y `FuelSegmentRef` no trae `frozenAt` (UX lo obtiene consultando el detalle del tramo). Además `E09` conserva su campo de referencia aparcado en km/L y debe actualizar su `EXPERIENCE.md` y su mockup al absorber la API de E04.
  resolved: 2026-12-15 — UX cerró los huecos con decisiones de conducta sin inventar contrato: selector de `Unidad` con inactivas etiquetadas `· inactiva` (con fallback a activas del catálogo de despacho mientras falte origen), `correctedByName` no mostrado en listas (`Corregida` con `correctedAt`; autor en `revisions[].actorName`), motivos de tramo genéricos en listas y `Viaje V-<tripNumber>` solo en detalle vía `trips[]`, firmeza consultada con `GET /fuel/segments/:id` (`isFrozen`/`frozenAt`) con `409 FUEL_SEGMENT_FROZEN` como última defensa, coherencia de píldoras/motivos/estados con los DTOs de E04 y `E09` alineado a `L/100 km` en `EXPERIENCE.md`, `catalogos-1.html` y su documento de corrida; decisiones registradas en `ux-epic-combustible/EXPERIENCE.md` y `ux-epic-combustible.md`.

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-combustible/ux-epic-combustible/ux-epic-combustible.md`
  summary: Huecos de contrato de E04 pendientes para arquitecto/Sofía antes de construir 4.4: origen de unidades inactivas para los filtros históricos y, opcionalmente, ampliar DTOs con correctedByName, tripNumber en FuelSegmentReason y frozenAt/isFrozen en FuelSegmentRef.
  evidence: la UX ya definió la conducta sin asumir contrato nuevo (activas del catálogo de despacho mientras no exista origen de inactivas; etiquetas genéricas en listas; `correctedAt` en listas y `revisions[].actorName` en detalle; `GET /fuel/segments/:id` para firmeza). `GET /api/v1/dispatch/catalogs` solo devuelve unidades activas a `supervisor`/`dueño`, `FuelLoadSummary`, `FuelSegmentReason` y `FuelSegmentRef` no traen esos campos y `overview.units[]` está sujeto a sus filtros; falta que arquitectura/Sofía defina un listado de unidades activas e inactivas para filtros o garantice `overview.units[]` sin filtros, y decida si amplía los DTOs. Ninguno bloquea 4.4 con el camino de lectura actual.
  resolved: 2026-12-15 — se agregó `GET /api/v1/fuel/units` (`FuelUnitOption`; `supervisor`/`dueño`; todas las unidades, activas primero y luego por `code`; lee `units(id, code, plate, is_active)`) y `AD-55` en el diseño y contrato de E04, versión 1.1.0; no cambia E02/E09, `GET /api/v1/admin/catalogos` ni los filtros de `overview`, y la captura sigue sobre activas del catálogo de despacho. Sofía debe realinear la historia 4.4 para consumir este listado en el selector `Unidad` de Tramos, Cargas y Vista global. Las ampliaciones opcionales se mantienen fuera del contrato: `correctedByName` (la lista usa `correctedAt`; autor en `revisions[].actorName`), `tripNumber` en `FuelSegmentReason` (etiquetas genéricas en listas; `Viaje V-<tripNumber>` resuelto contra `trips[]` en detalle) y `frozenAt`/`isFrozen` en `FuelSegmentRef` (firmeza vía `GET /fuel/segments/:id` y `409 FUEL_SEGMENT_FROZEN` como defensa); si producto las pide, se amplían en una versión posterior.

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-combustible/tickets/story-salida-a-cargar-captura-y-correccion-de-la-carga-plan.md`
  summary: Extraer la matemática pura de combustible al paquete workspace `@geokontrol/fuel` cuando lleguen el reparto, la geometría y las conversiones de la historia 4.2; la 4.1 dejó la derivación de tramos en `apps/api/src/fuel/segment-rebuild.ts`.
  evidence: `AD-49` propone que la matemática pura viva en `@geokontrol/fuel` y que `apps/api` la ejecute; la 4.1 solo necesita la secuencia determinista de tramos y sus totales, que hoy implementa `apps/api/src/fuel/segment-rebuild.ts` con pruebas propias, y no implementa todavía piezas de viaje, huecos, reparto ni comparación. Al crear el paquete habrá que actualizar el `pretest` de `apps/api` para compilarlo, como ya hace con `core` y `telemetry`.
  resolved: 2026-12-15 — la historia 4.2 creó `packages/fuel` (`@geokontrol/fuel`) con derivación de tramos, distancia observada con interpolación de cortes, reparto en centésimas y conversión `l100kmToKmPerL`; `apps/api` la consume y `pretest`, el script `test` raíz y `infra/Dockerfile` la compilan.

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-combustible/tickets/story-tramo-de-llena-a-llena-y-reparto-por-viaje-plan.md`
  summary: Backfill masivo de tramos cerrados anteriores a 4.2 con `calculated_at IS NULL` y consumidor de la cola `fuel_segment_recalc_requests`/puntos atrasados/veredictos, más carga de detalle desde una instantánea de lectura consistente y consulta de telemetría agrupada por segmento.
  evidence: La revisión adversarial/edge-case/verification-gap de 4.2 dejó fuera por alcance de la historia 4.3 la reconciliación por puntos atrasados, cierres de viaje y veredictos, el drenado de `fuel_segment_recalc_requests` (el trigger `trip_verdicts_fuel_enqueue` de la migración `202612150005` ya encola pero nadie lo consume) y el backfill de tramos cerrados previos que no reciban una nueva carga/corrección en su unidad; 4.2 sí recalcula dentro de la transacción de captura/corrección y recupera los cerrados con `calculated_at IS NULL` cuando se toca la unidad.
  resolved: 2026-12-16 — el consumidor de la cola, el encolado de puntos atrasados en push y barrido, el backfill de cerrados con `calculated_at IS NULL`, la costura interna y el trabajo `fuel-reconcile` quedaron entregados en la historia 4.3; la instantánea consistente del detalle y la telemetría agrupada pasan al ticket `story-endurecer-vista-global-y-detalle-de-tramo-de-combustible.md`.

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-combustible/tickets/story-salida-a-cargar-captura-y-correccion-de-la-carga-plan.md`
  summary: Completar las pestañas Tramos y Vista global de `/combustible`, la entrada por defecto por rol y el bloqueo preventivo de corrección sobre tramo firme cuando exista el detalle de tramo de la historia 4.2/4.4.
  evidence: la 4.1 entrega la pestaña `Cargas` con captura, detalle, corrección y foto; `/combustible` redirige a `/combustible/cargas` para supervisor y dueño y `Tramos`/`Vista global` son marcadores de posición. El UX pide por defecto `Tramos` para supervisor y `Vista global` para dueño, y el formulario de corrección solo puede bloquear las métricas de entrada si el detalle de carga expone el estado `isFrozen` del tramo; la 4.1 lo resuelve al recibir `409 FUEL_SEGMENT_FROZEN` del servidor.
  resolved: 2026-12-16 — las pestañas Tramos y Vista global, la entrada por defecto por rol y el bloqueo preventivo de tramo firme al abrir `Corregir carga` con `GET /api/v1/fuel/segments/:id` quedaron entregados en 4.3, 4.4 y `e372cee`; el `409 FUEL_SEGMENT_FROZEN` sigue como respaldo.

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-combustible/tickets/story-salida-a-cargar-captura-y-correccion-de-la-carga-plan.md`
  summary: Implementar los endpoints de tramos, atribución, vista global, referencia administrativa y la costura interna de reconciliación con el trabajo `fuel-reconcile` del worker (historias 4.2 a 4.4).
  evidence: la 4.1 creó las cinco migraciones del diseño y la reconstrucción de totales de tramos no congelados, pero deja fuera por corte de la épica `GET /fuel/segments`, `GET /fuel/segments/:id`, `GET /fuel/trips/:id/attribution`, `GET /fuel/overview`, `GET/PUT /admin/combustible/*`, `POST /internal/fuel/reconcile`, el reparto entre viajes, la comparación contra referencia y el encolado/reintento de OSRM; la cola y la tabla de caché ya existen en la base para esas historias.
  resolved: 2026-12-16 — entregados en 4.2–4.4: tramos, detalle, atribución, vista global, referencia administrativa, costura interna, reparto, comparación, encolado y reintento de OSRM; `AD-55` agregó además `GET /api/v1/fuel/units` en el contrato v1.1.0.

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-combustible/tickets/story-salida-a-cargar-captura-y-correccion-de-la-carga-plan.md`
  summary: Atender los hallazgos no críticos de la revisión de 4.1: enlace profundo `/combustible/cargas?load=<id>`, invalidación de campos derivados y comparaciones al corregir, cascada de hijos de tramos al reconstruir (4.2/4.3), y pruebas de filtros del listado y de los triggers de encolado.
  evidence: la revisión adversarial/edge-case/verification-gap dejó estos puntos sin parchear por ser no críticos o pertenecer a historias posteriores; el plan de 4.1 los registra en `Review Triage Log`.
  resolved: 2026-12-16 — enlace profundo `?load=<id>`, bloqueo preventivo de tramo firme y diferidos de UI entregados en `e372cee` (`story-cerrar-diferidos-de-ui-de-combustible.md`); pruebas faltantes de filtros y triggers entregadas en `805f9a0` (`story-pruebas-faltantes-de-filtros-y-triggers-de-combustible.md`); la cascada de hijos queda cubierta por `ON DELETE CASCADE` y las comparaciones derivadas se recalculan en 4.3/4.4.

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-combustible/tickets/story-viaje-incompleto-huecos-estimados-y-reconciliacion-plan.md`
  summary: Quedan pendientes del diferido de la revisión de 4.2 la carga del detalle de tramo desde una instantánea de lectura consistente y la consulta de telemetría agrupada por segmento; los puntos de reconciliación nombrados en la 4.3 (consumidor de la cola, `enqueueFuelRecalcForPoint` en push y barrido, backfill de `calculated_at IS NULL`, costura interna y trabajo `fuel-reconcile`) quedaron resueltos en esta historia.
  evidence: `recalculateSegment` lee el tramo, los viajes y los puntos de telemetría en consultas separadas fuera de la transacción de escritura, y el detalle de tramo carga cargas, viajes y comparación en paralelo; agrupar telemetría por segmento y tomar una instantánea consistente del detalle siguen sin implementarse porque no eran requisito de la 4.3 y quedan como optimización/endurecimiento de lectura para una pasada posterior.
  decision: 2026-12-16 — `AD-58` (diseño E04 v1.2.0, contrato v1.2.0, ADR `adr-overview-combustible-ventana-acotada-y-lectura-consistente.md`): `GET /fuel/segments/:id` lee cabecera, cargas, piezas y comparación en una transacción `REPEATABLE READ READ ONLY` propia; el recálculo agrupa la telemetría de todos los viajes del tramo en una consulta por ventana común/particionada sin cambiar distancias ni cortes.
  resolved: 2026-12-16 — construido en `c4ff1a8` (`story-endurecer-vista-global-y-detalle-de-tramo-de-combustible.md`): detalle de tramo y `overview` en `REPEATABLE READ READ ONLY`, recálculo con telemetría agrupada y ventana común.

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-combustible/tickets/story-viaje-incompleto-huecos-estimados-y-reconciliacion-plan.md`
  summary: Administración del rendimiento de referencia por unidad (endpoints de administrador), vista global con promedio de flota ponderado, entrada por defecto por rol en `/combustible` y presentación/pruebas de comparación por rol (historia 4.4).
  evidence: la 4.3 escribe la versión vigente de comparación del tramo cerrado y al congelar con la referencia actual de `units`, la expone en el resumen y el detalle del tramo y la fija con su referencia conservada; la administración de la referencia, `/api/v1/fuel/overview`, el promedio de flota, la entrada por defecto de supervisor/dueño y los estados de comparación por rol quedan expresamente fuera de esta historia y se atienden en la 4.4.
  resolved: 2026-12-16 — entregado en 4.4 (commits `b7d7d2f` y `82409b7`): referencia administrativa, `GET /api/v1/fuel/overview`, `GET /api/v1/fuel/units`, promedio de flota como contexto, consumo acumulado, entrada por rol y presentación/pruebas de comparación por rol.

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-combustible/tickets/story-viaje-incompleto-huecos-estimados-y-reconciliacion-plan.md`
  summary: Endurecer la ejecución del trabajo `fuel-reconcile`: el timeout HTTP del worker (10 s) puede vencer mientras la API sigue procesando hasta 50 tramos secuenciales con OSRM, y no hay candado de instancia única del lado del servidor ni cancelación de la petición.
  evidence: la revisión adversarial de 4.3 señaló que `withAdvisoryLock` libera el lock del worker al abortar el fetch aunque el handler siga escribiendo; el siguiente ciclo podría solapar otra reconciliación. No es un requisito funcional de la 4.3 y amerita presupuesto/async job o candado en la costura interna.
  decision: 2026-12-16 — `AD-56` (diseño E04 v1.2.0, contrato v1.2.0, ADR `adr-reconciliacion-combustible-single-flight-y-presupuesto.md`): autoridad single-flight con advisory lock de sesión de PostgreSQL del servidor (`FUEL_RECONCILE_SERVER_LOCK_KEY`), presupuesto interno de 6000 ms + una llamada OSRM en curso, presupuesto síncrono de captura/corrección de 2000 ms con respaldo en `fuel_segment_recalc_requests`; sin cambiar el contrato público de cargas ni la costura interna `reconcile`/`start-by-unit`. No se agrega lease/heartbeat ni job asíncrono nuevo.
  resolved: 2026-12-16 — construido en `5779d34` (`story-endurecer-reconciliacion-de-combustible-frente-a-timeout.md`): lock de sesión del servidor, presupuestos 6000/2000 ms, cola conservada y pruebas de solape/timeout/congelamiento.

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-combustible/tickets/story-viaje-incompleto-huecos-estimados-y-reconciliacion-plan.md`
  summary: Definir invalidación de la caché `fuel_gap_estimates` cuando se reconstruye el extracto de OSRM o cambia el perfil de ruteo, y política de retry/dead-letter para fallos permanentes de OSRM.
  evidence: la caché se indexa solo por par de puntos reales sin versión del extracto (el diseño lo trata como estable), y los reintentos de `ruteo_no_disponible` no tienen tope de intentos ni estado terminal; una avería prolongada deja el tramo bloqueado para congelamiento y agrega versiones de comparación en cada reintento. La 4.3 cumple 15/30/60 min y el bloqueo al congelar, pero no define la operación de recuperación.
  decision: 2026-12-16 — `AD-57` (diseño E04 v1.2.0, contrato v1.2.0, ADR `adr-cache-osrm-versionada-y-dead-letter-de-combustible.md`): `fuel_gap_estimates` se versiona por `OSRM_ROUTING_VERSION` (default `v1`) en su clave; `ruteo_no_disponible` reintenta 15/30/60 hasta 4 fallos consecutivos y pasa a dead-letter terminal (`dead_lettered_at`, `terminal_reason`) que no bloquea el congelamiento ni inserta versión nueva de comparación si el resultado es idéntico. Migración nueva y reversible propuesta `202612160002_fuel_reconciliation_cache_dead_letter.sql` (la crea el ticket; no creada en esta pasada).
  resolved: 2026-12-16 — construido en `ac67c00` (`story-versionar-cache-osrm-y-limitar-reintentos-de-combustible.md`): caché versionada por `OSRM_ROUTING_VERSION`, dead-letter al 4.º fallo, migración reversible `202612160002`, runbook `requeue-fuel-dead-letter.sql` y pruebas de versión/dead-letter/congelamiento/identidad.

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-combustible/tickets/story-viaje-incompleto-huecos-estimados-y-reconciliacion-plan.md`
  summary: Evaluar mover el recálculo posterior a captura/corrección a la cola o acotar su presupuesto de OSRM, y mostrar en la UI que un hueco partido entre dos tramos es una porción del intervalo completo.
  evidence: la captura/corrección espera el recálculo síncrono antes de responder, por lo que un OSRM lento con varios viajes alarga la petición; además, un hueco partido por una llena se lista en ambos tramos con el intervalo completo y la distancia asignada a cada porción. Son mejoras de latencia y presentación detectadas en la revisión de 4.3, no incumplimientos de sus requisitos.
  decision: 2026-12-16 — `AD-56` (diseño E04 v1.2.0, contrato v1.2.0, ADR `adr-reconciliacion-combustible-single-flight-y-presupuesto.md`): el recálculo síncrono de captura/corrección tiene presupuesto de 2000 ms; al agotarse o si el lock del servidor está ocupado, el tramo queda en `fuel_segment_recalc_requests` (`reason` carga/correccion, attempts 0) y la respuesta pública no cambia.
  resolved: 2026-12-16 — la parte de API/presupuesto quedó entregada en `5779d34` (`story-endurecer-reconciliacion-de-combustible-frente-a-timeout.md`) y la nota de porción en UI en `e372cee` (`story-cerrar-diferidos-de-ui-de-combustible.md`).

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-combustible/arch-epic-combustible/arch-epic-combustible.md`
  summary: Limpiar notas residuales de documentación tras la sincronización de E04: el diseño de E02 (md/html) aún menciona captura de odómetro sobre la parada de gasolinera, AD-14 de la espina no menciona E04 en la lectura del dueño, la portada de `ux-epic-combustible` dice 24 DTOs/14 endpoints y el texto de filtros de UX quedó redactado para antes de AD-55.
  evidence: Winston y Sally lo detectaron al cerrar sus tareas del 2026-12-15; son cambios documentales sin efecto en código ni contrato y no bloquean la historia 4.4.
  resolved: 2026-12-16 — notas residuales limpiadas en `5f42e20` (`story-limpiar-notas-residuales-de-documentacion-de-e04.md`): diseño de E02 sin odómetro, AD-14 con E04 en lectura del dueño, portada UX con 25 DTOs/15 endpoints y filtros con `GET /api/v1/fuel/units`.

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-combustible/tickets/story-referencia-comparacion-y-vistas-por-rol-plan.md`
  summary: Hacer independiente de la hora del día la prueba E05 `lee el cierre y el veredicto en la jornada y en el viaje en vivo` (`apps/api/test/integration/e05-jornada-cierre.test.ts`), que crea un viaje con `plannedDepartureAt = Date.now() + 1h` y consulta la jornada con la fecha local de hoy; después de las 23:00 en `America/Mexico_City` el viaje cae en el día siguiente y no aparece en la respuesta.
  evidence: En la corrida de la suite de API del 2026-12-15 a las 23:09 hora local, la prueba falló (`unjudgedTrip` `undefined`) y el archivo E05 quedó 44/45; a las 22:44 la misma suite completa había pasado 342/342. El fallo es de la prueba E05, no de E04-S4, y no se corrigió por quedar fuera del alcance de esta historia.
  resolved: 2026-12-16 — prueba anclada a un día operativo pasado y fijo con `closedAt` explícito; pasó en la suite completa de API 347/347 (story-pruebas-de-api-independientes-de-la-hora-local.md).

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-combustible/tickets/story-referencia-comparacion-y-vistas-por-rol-plan.md`
  summary: Acotar y hacer consistente `GET /api/v1/fuel/overview`: hoy carga todos los tramos cerrados y comparaciones en memoria en tres consultas independientes, sin paginación ni rango máximo.
  evidence: revisión `bmad-review` del 2026-12-15 sobre `b7d7d2f`; con filtros limpios en un histórico maduro crece el payload y la latencia, y lecturas concurrentes entre las tres consultas pueden devolver totales que no cuadran en una misma instantánea. Para 20–40 unidades no bloquea E04-S4; conviene agregar en SQL o acotar rango y usar una transacción de lectura consistente.
  decision: 2026-12-16 — `AD-58` (diseño E04 v1.2.0, contrato v1.2.0, ADR `adr-overview-combustible-ventana-acotada-y-lectura-consistente.md`), con decisión de producto del dueño del 2026-12-16: `overview` sin filtros usa últimos 30 días calendario en `America/Mexico_City`; con `from`/`to` exige ambos y máximo 366 días calendario; `filters` devuelve el rango efectivo y el DTO no cambia. Lee en una transacción `REPEATABLE READ READ ONLY` de una conexión. UX/Sofía deben ajustar «Limpiar filtros» para volver a últimos 30 días.
  resolved: 2026-12-16 — construido en `c4ff1a8` (`story-endurecer-vista-global-y-detalle-de-tramo-de-combustible.md`): ventana default de 30 días locales, exigencia de ambos extremos, máximo 366 días con `400 VALIDATION_ERROR`, `filters` efectivo, lectura consistente y pruebas de concurrencia/rango grande; queda solo la sincronización documental de UX.

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-combustible/tickets/story-referencia-comparacion-y-vistas-por-rol-plan.md`
  summary: Mostrar error y reintento cuando falla `GET /api/v1/fuel/units` en los selectores de Unidad de Tramos, Cargas y Vista global.
  evidence: revisión `bmad-review` del 2026-12-15; hoy los tres paneles hacen `catch { setUnits([]) }` y el selector queda silenciosamente sin opciones (incluidas las inactivas). Se decidió no ampliar los parches críticos de UI; conviene un estado de error/deshabilitado con reintento.
  resolved: 2026-12-16 — error con `Reintentar` en los tres selectores de Unidad entregado en `e372cee` (`story-cerrar-diferidos-de-ui-de-combustible.md`).

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-combustible/tickets/story-referencia-comparacion-y-vistas-por-rol-plan.md`
  summary: Unificar la validación/normalización de la referencia L/100 km y el formateo decimal entre `@geokontrol/core`, `apps/api` y `apps/web`.
  evidence: revisión `bmad-review` del 2026-12-15; `normalizeFuelReference` se reimplementa en `AdminCatalogosPage.tsx` y `formatFixed` se repite en `fuel-reference-routes.ts`, `overview.ts` y `segments.ts`. Es deuda de mantenimiento sin defecto funcional actual; un helper puro compartido evitaría deriva de reglas y mensajes.
  resolved: 2026-12-16 — aplicado en `7549655`: `divRound`/`formatScaled` en `packages/fuel/src/decimal.ts`, `formatFixed`/`iso`/`isoOrNull`/`parseJsonArray` y rango en `apps/api/src/fuel/shared.ts`, `normalizeFuelReferenceL100km` en `@geokontrol/core`, y `segmentStatus.tsx` compartido en la web.

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-combustible/tickets/story-referencia-comparacion-y-vistas-por-rol-plan.md`
  summary: Etiquetar en Vista global cuando el último tramo cerrado de una unidad es `sin_calcular` y `latestSegment` apunta a un cerrado anterior con comparación vigente.
  evidence: revisión `bmad-review` del 2026-12-15; el contrato `FleetUnitFuelSummary.latestSegment` exige comparación no nula, así que el API omite un cerrado más reciente sin comparación y la UI muestra «Último tramo cerrado» con fecha anterior. La lista de incompletos sí incluye el `sin_calcular`; falta una etiqueta que distinga «Último tramo evaluado» cuando hay cerrados posteriores pendientes.
  resolved: 2026-12-16 — etiqueta `Último tramo evaluado` y aviso de cerrado posterior sin calcular entregados en `e372cee` (`story-cerrar-diferidos-de-ui-de-combustible.md`).

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-combustible/tickets/story-referencia-comparacion-y-vistas-por-rol-plan.md`
  summary: Hacer independiente de la hora local la prueba E02-S5 `edita paradas y salida con una versión nueva y bloquea la edición tras el arranque` (`apps/api/test/dispatch-trips.test.ts`), que usa `departureAt = Date.now() + 30 min` y choca con el cambio de día local cuando se ejecuta pasadas las ~23:30.
  evidence: En la corrida de API del 2026-12-15 a las 23:44–23:47 hora local falló con 409 (antes había pasado en la corrida de las 23:10); junto con la prueba E05 dependiente de la hora, deja roja la suite nocturna por causas ajenas a E04-S4. AGENTS ya documenta el fallo de reloj antes de ~12:20; este es el mismo patrón al cruzar la medianoche local y no se corrigió por quedar fuera del alcance de esta historia.
  resolved: 2026-12-16 — E02-S5 fija la salida tarde a `now() - 25 min` sin mover la fecha operativa y `dispatch-trips` elige la salida dentro del día operativo del viaje; pasó en la suite completa de API 347/347 (story-pruebas-de-api-independientes-de-la-hora-local.md).

- source_plan: `_bmad-output/backlog/story-endurecer-vista-global-y-detalle-de-tramo-de-combustible.md`
  summary: Sincronizar en UX el texto de «Limpiar filtros» de Vista global para que vuelva a los últimos 30 días locales (AD-58) en lugar de consultar todo el histórico.
  evidence: Decisión del dueño del 2026-12-16 registrada en AD-58 y en la historia `story-endurecer-vista-global-y-detalle-de-tramo-de-combustible.md`; pendiente de que Sally actualice `ux-epic-combustible/EXPERIENCE.md` y el mockup; el cambio de comportamiento y su prueba web van en ese ticket.
  resolved: 2026-12-16 — Sally actualizó `ux-epic-combustible/EXPERIENCE.md`, `ux-epic-combustible.md` y `mockups/combustible-1.html` (estado «Rango inválido») para que «Limpiar filtros» de Vista global limpie Unidad y vuelva al rango por defecto de últimos 30 días en `America/Mexico_City` (`AD-58`), documentando la validación de rango (`Indica Desde y Hasta.`, `La fecha Desde no puede ser posterior a Hasta.`, `El rango no puede exceder 366 días calendario.`, `400 VALIDATION_ERROR` con `fields.from`/`fields.to`); las unidades `km/L` y `L/100 km` no cambian.

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-planeado-contra-real/arch-epic-planeado-contra-real/arch-epic-planeado-contra-real.md`
  summary: Captura de una traza real completa en la puerta Fase 1 de E07 (puntos del localizador, eventos de geocerca y versión de ruta vigente) guardada como fixture de aceptación de E08-S1.
  evidence: `E08-OQ-02` y la compuerta dura del PRD de E08 exigen verificar de punta a punta sobre una traza real, además de los dobles; `deferred-work.md` ya registra que el fixture sintético de ingesta de E05 se sustituye en la puerta Fase 1 de E07 cuando exista el equipo en sitio. Sin esa captura `E08-S1` puede construirse pero no pasa a `done`, y `E08` no se cierra.
  resolved: 2026-12-26 - captura real exportada desde la puerta Fase 1 (viaje `01a2b599-db98-785a-9cc8-5c4a5a80c6cc` de U-01, cerrado con veredicto completo cobertura 1.0000, export `01a2b5d4-2583-7eeb-ac36-e2e3d6dbad1f`), guardada byte a byte en `packages/analysis/test/fixtures/e07/traza-real-V1-v1.json` (SHA-256 `37be1e145e7c0641e407a97ceea69d1088f5902a6d807e2b348f73d4d8c27181`); la suite condicional `e08-analysis-trace-fixture.test.ts` pasó en la suite completa de API (52/52 archivos, 552/552 pruebas) contra PostgreSQL 18 desechable NUEVO en 55432 con ciclo de 40 migraciones.

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-planeado-contra-real/arch-epic-planeado-contra-real/arch-epic-planeado-contra-real.md`
  summary: Verificar la ruta positiva de `E08-REQ-26` (hora, canal y evidencia del evento de entrega de E03 mostrados junto al arribo de E05) cuando exista el contrato de E03.
  evidence: El contrato de E03 no existe todavía; el diseño de E08 reserva `orders[].deliveryEvent` y deja `null` sin marcar incompleto ni error. `E08` no bloquea a `E03` ni `E03` bloquea a `E08`; `E08-S1` prueba la ausencia con `deliveryEvent = null` y la ruta positiva se agrega al abrir `E03` (AD-65, `GAP-E08-UX-10`).
  resolved: 2026-12-26 - ruta positiva adoptada en contrato E08 v1.1.0: `loadStops` lee `delivery_event_analysis_v` (E03 v1.3.0) en solo lectura y el detalle expone `orders[].deliveryEvent` `{ occurredAt corregido, channel, evidence }` y `orders[].evidenceReference` (`firma:<id>|foto:<id>|null`); la integración PostgreSQL 18 `e08-analysis-e03-evidence.test.ts` cubre campo, mostrador, ausencia, resumen antiguo y congelamiento.

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-planeado-contra-real/tickets/story-ficha-del-viaje-tiempo-pedido-trayectoria-y-corredor-plan.md`
  summary: E08-S1 quedó construida en `built`; no pasa a `done` hasta que exista el fixture de la traza real de E07 Fase 1 y la verificación de punta a punta sobre esa traza, además de los dobles.
  evidence: La compuerta dura (`E08-OQ-02`) exige puntos del localizador, eventos de geocerca y versión de ruta vigente de un viaje completo capturado en la puerta Fase 1 de E07; hoy solo hay dobles deterministas y la integración PostgreSQL con datos sintéticos. El bloque `fuel` completo queda en 8.2 y la reconciliación, congelamiento por componentes y API por rango para E06 en 8.3; la ruta positiva de `E08-REQ-26` espera el contrato de E03.
  resolved: 2026-12-26 - el fixture real `packages/analysis/test/fixtures/e07/traza-real-V1-v1.json` está guardado y la prueba condicional `e08-analysis-trace-fixture.test.ts` se ejecutó y pasó sin omitirse en la suite completa de API contra PostgreSQL 18 desechable NUEVO en 55432 con ciclo de 40 migraciones (52/52 archivos, 552/552 pruebas); `E08-S1` se cerró en `done` sin cambiar DTOs, endpoints ni la tabla de resumen.

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-planeado-contra-real/tickets/story-viajes-no-comparables-reconciliacion-y-base-para-e06-plan.md`
  summary: E08-S3 quedó construida y cerrada en `done` (`a009d5b`) con la API por rango para E06; el informe mensual, la banda KR-2.1 y la comparación multi-periodo siguen fuera de E08 y corresponden a `E06`, y el cierre de E08 en `done` sigue sujeto a la compuerta de traza real de E07 Fase 1 ya registrada.
  evidence: El alcance de la historia excluye expresamente el informe mensual y la comparación multi-periodo; `GET /api/v1/analysis/summaries` entrega los resúmenes materializados y su congelamiento para que E06 agregue sin recalcular. La compuerta dura de E07 Fase 1 sigue pendiente para 8.1/E08.

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-planeado-contra-real/tickets/story-viajes-no-comparables-reconciliacion-y-base-para-e06-plan.md`
  summary: Extraer a un módulo compartido la validación de rango/retención y la paginación por cursor que hoy repiten `apps/api/src/analysis/list.ts` y `summaries.ts`, para que los dos lectores no diverjan en mensajes o reglas de cursor.
  evidence: Revisión quick 2026-12-17: `summaries.ts` replica el patrón de `list.ts`; ya se alineó `Indica Desde y Hasta.` con `fields.from`/`fields.to` en ambos, pero cualquier cambio futuro de retención, fechas o cursor debe replicarse a mano en dos archivos.

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-dispositivos/tickets/tickets.toml`
  summary: Pasada breve de alineación de UX de E07: retirar de los artefactos de Sally las notas obsoletas que dicen que no existe `arch-epic-dispositivos`/`contract.yaml` y marcar como resueltas las preguntas al dueño 1–7, y alinear las etiquetas de estados citadas en `EXPERIENCE.md`/`ux-epic-dispositivos.md` con los botones reales de los mockups (`Alta: rechazos`, `Dueño (lectura)`, `Puerta abierta`/`Puerta cerrada`, `Dueño (puerta)`).
  evidence: `ux-epic-dispositivos.md` (sección «Huecos del contrato reportados») y `ux-epic-dispositivos/EXPERIENCE.md` («Contract notes and gaps», líneas 388–409) todavía afirman que falta el contrato de arquitectura y dejan abiertas preguntas que el PRD cerró el 2026-12-17 y que `arch-epic-dispositivos` y `contract.yaml` resolvieron; los textos de `EXPERIENCE.md` y de las historias citan algunos estados con nombres distintos a los botones de `mockups/dispositivos-1.html` y `dispositivos-2.html`. Las historias de E07 ya citan los nombres reales de los mockups y siguen el contrato; no bloquea construir.

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-dispositivos/tickets/story-alta-por-lote-vinculo-y-repuesto-plan.md`
  summary: La UI de Dispositivos de E07-S1 entrega Inventario, alta por lote y ficha con vínculo/reasignación/repuesto/bajas, firmware y SIM; las pestañas Línea diaria y Puerta Fase 1 y la ruta Verificación en sitio quedan como rutas protegidas con marcador sin API ni lógica, y `photos` del inventario viaja vacío hasta E07-S2/S3/S4.
  evidence: El alcance de S1 excluye salud con refresco, verificación/fotos, job de línea diaria y puerta/fixture; el guard y las rutas `/dispositivos/*` ya aceptan solo supervisor/dueño según AD-80.

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-dispositivos/tickets/story-alta-por-lote-vinculo-y-repuesto-plan.md`
  summary: Endurecer la reversión de `infra/migrations/202612170004_dispositivos_intake_schema.sql` si se ejecuta sobre una base con filas de lote que violan los checks originales; el `down` re-agrega las constraints como `NOT VALID` para no fallar con tablas append-only y un rollback completo con datos requiere archivar o limpiar `device_intake_rows`.
  evidence: `device_intake_rows` tiene trigger append-only y el lote parcial persiste filas rechazadas con captura manual sin confirmar y variante `otra`; la reversión no puede normalizar esas filas sin borrar auditoría.

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-dispositivos/tickets/story-salud-del-dispositivo-verificacion-en-sitio-y-evidencia-plan.md`
  summary: Confirmar en la prueba de humo de E05 contra la versión fijada de Traccar el nombre exacto de los atributos de voltaje y firmware (`attributes.power` y `attributes.softwareVersion`, OQ-E07-3).
  evidence: E07-S2 dejó la costura aditiva de E05 (mapeo opcional sin cuarentena, `telemetry_points.voltage_v`, proyección `last_voltage_*`/`last_reported_firmware*` por `origin_time`) y el supuesto de OQ-E07-3 documentado en la historia; si la prueba de humo confirma otro nombre solo cambia el mapeo en `packages/telemetry/src/traccar.ts` sin tocar el contrato de E07.

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-dispositivos/tickets/story-salud-del-dispositivo-verificacion-en-sitio-y-evidencia-plan.md`
  summary: Mantener `fase_2_plus` deshabilitada en `TrackingSettingsPanel.tsx` con nota visible hasta que el dueño cierre la definición de la tanda Fase 2+ (OQ-E07-2); el backend conserva el campo y la respuesta defensiva.
  evidence: Decisión del dueño del 2026-12-17 incorporada en AD-76 y E07-S2; la opción queda visible pero deshabilitada en el panel de parámetros y el endpoint `PUT /api/v1/admin/seguimiento/parametros` sigue aceptando el valor para cuando se cierre la pregunta.

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-dispositivos/tickets/story-salud-del-dispositivo-verificacion-en-sitio-y-evidencia-plan.md`
  summary: E07-S2 entregó salud con refresco de 45 s, verificación/fotos/firma/revisión y la extensión aditiva de parámetros; quedan fuera por diseño las pestañas Línea diaria y Puerta Fase 1 (E07-S3/S4) y la señal de defectos de la puerta se queda en los datos `device_reviews`/`device_review_defects` listos para S4.
  evidence: El alcance de S2 excluye job de línea diaria, escalamientos, acuse, puerta Fase 1 y fixture; el inventario ya sirve fotos reales y la verificación/revisión firmadas quedan inmutables por API y triggers.

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-dispositivos/tickets/story-linea-diaria-de-equipos-sin-reporte-y-escalamiento-plan.md`
  summary: OQ-E07-1 queda como supuesto construido: la línea diaria y su escalamiento no se recalculan ni corrigen ante un punto atrasado posterior; si el dueño o el arquitecto piden una corrección explícita de una línea emitida, será un cambio posterior con su propio registro y migración.
  evidence: E07-S3 implementa snapshot append-only por `close_date` (`device_daily_lines`/`device_daily_line_items`) y el trigger de base rechaza `UPDATE`/`DELETE`; la integración PostgreSQL con reloj controlado inserta un punto atrasado con hora anterior al primer cierre después de acusar el primer aviso y demuestra que la primera línea y su escalamiento no cambian, mientras la tercera línea marca al mismo equipo como escalado y crea un aviso nuevo.

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-dispositivos/tickets/story-linea-diaria-de-equipos-sin-reporte-y-escalamiento-plan.md`
  summary: `device_daily_line_items` guarda la instantánea de `unit_id`, `unit_code`, `unit_plate` e `imei`, pero no una columna `unit_is_active`; el DTO `DeviceDailyLineItem.unit.isActive` toma el estado corriente de `units` para poder mostrar `Unidad inactiva` si la unidad se da de baja después del cierre, sin alterar código/placa/IMEI congelados. Si se exige congelar también `isActive`, añadir una migración aditiva reversible.
  evidence: El contrato y la migración `202612170003_dispositivos_operations.sql` definen la tabla de ítems con esas columnas y `DeviceUnitRef` exige `isActive`; no se editó la migración aplicada.

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-dispositivos/tickets/story-linea-diaria-de-equipos-sin-reporte-y-escalamiento-plan.md`
  summary: El advisory lock local `20261222` que exige el contrato para `devices-daily-line` coincide con el número usado por el job existente `analysis-reconcile` (`20_261_222`); si ambos ciclos se solapan, uno de los dos puede saltarse ese ciclo de 60 s y reintentar en el siguiente. No bloquea la entrega porque ambos jobs son idempotentes y de corta duración; si se quiere eliminar la serialización, renumerar la llave de uno de los jobs con acuerdo de contrato.
  evidence: `apps/worker/src/jobs/analysis-reconcile.ts` usa `20_261_222` y `contract.yaml` (`device_daily_line_advisory_lock_key: 20261222`) fija el mismo valor para `devices-daily-line`; E07-S3 respeta la llave del contrato.

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-dispositivos/tickets/story-linea-diaria-de-equipos-sin-reporte-y-escalamiento-plan.md`
  summary: Queda fuera de E07-S3, por alcance, la puerta Fase 1, el semáforo de tres señales y la exportación del fixture de traza real (E07-S4).
  evidence: La historia E07-S3 termina en línea diaria, escalamiento/acuse y tablero; E07-S4 sigue en backlog con `after: [3]` y `hitl: true`.

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-dispositivos/tickets/story-puerta-fase-1-semaforo-y-fixture-de-traza-real-para-e08-plan.md`
  summary: Captura real del fixture de traza v1 para E08 pendiente de operación (`hitl: true`): requiere una sola unidad FMC130 instalada y verificada con un viaje real cerrado y veredicto completo; el semáforo 10/10 (y ≤ 1/10 defectos) sigue siendo solo la compuerta operativa de Fase 1 para escalar la flota y no bloquea la liberación del software ni el cierre de `E08-S1`/`E08`; la exportación se permite con la puerta abierta o cerrada si hay un viaje elegible; el archivo descargado desde la puerta Fase 1 debe guardarse en `packages/analysis/test/fixtures/e07/traza-real-V<tripNumber>-v1.json`. Sin ese archivo la compuerta de cierre de `E08-S1`/`E08` sigue pendiente y la nueva prueba condicional `apps/api/test/integration/e08-analysis-trace-fixture.test.ts` permanece omitida; las pruebas de E07-S4 con datos sembrados no sustituyen la captura real ni marcan la compuerta como cumplida.
  evidence: Decisión del dueño del 2026-12-17 (ADR `adr-fixture-de-traza-real-de-e07-para-e08.md`, AD-79) actualizada por la decisión del dueño del 2026-12-25 (PRD de E07 v1.2.1, hoja de instalación y runbook, commit 5db524d); el código, el semáforo, la exportación registrada append-only y la descarga se construyeron y probaron con PostgreSQL desechable, pero no existe todavía un fixture real guardado en el repositorio.
  resolved: 2026-12-26 - captura real completada con U-01 (FMC130 IMEI 865124073599112) y el viaje real `01a2b599-db98-785a-9cc8-5c4a5a80c6cc` (2026-12-26, tripNumber 1) cerrado con veredicto completo y cobertura 1.0000; exportación `01a2b5d4-2583-7eeb-ac36-e2e3d6dbad1f` registrada en `device_fixture_exports`, fixture guardado en `packages/analysis/test/fixtures/e07/traza-real-V1-v1.json` (70,686 bytes, SHA-256 `37be1e145e7c0641e407a97ceea69d1088f5902a6d807e2b348f73d4d8c27181`), geocerca del Corralón corregida y suite condicional E08 en verde sin omisiones (API 52/52 archivos, 552/552 pruebas).


- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-dispositivos/tickets/story-registro-automatico-de-localizadores-en-traccar-plan.md`
  summary: Precisar en una revisión posterior del PRD de épica el texto de `E07-REQ-119`, que generaliza todo fallo de registro en Traccar a `pendiente`, para reflejar la distinción vinculante del contrato v1.1.0, la UX v1.1.0 y la decisión del dueño del 2026-12-24 entre `pendiente` (red/timeout/429/5xx/configuración ausente) y `error` (4xx/401/conflicto sin resolver/duplicado en GET), ambos reintentables cada ciclo.
  evidence: `E07-REQ-119` se mantiene citado verbatim en la historia E07-S5; la decisión del 2026-12-24 quedó registrada como supuesto vinculante en la historia y en el contrato `traccar_sync`/ADR, sin editar el PRD de épica.

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-dispositivos/tickets/story-registro-automatico-de-localizadores-en-traccar-plan.md`
  summary: Corregir en una próxima pasada de arquitectura/contrato la afirmación de que `TRACCAR_TIMEOUT_MS` ya está en `infra/docker-compose.yml` y `.env.example`; el cliente interno `apps/worker/src/traccar.ts` usa 10 000 ms por defecto si la variable falta o no es válida.
  evidence: Decisión del dueño del 2026-12-24 en la historia E07-S5: no se agrega variable nueva ni cambios a Compose/.env.example en esta historia, se respeta el default de 10 000 ms del cliente interno; la imprecisión documental del contrato/arquitectura v1.1.0 no bloquea la construcción y se corrige después.

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-dispositivos/tickets/story-registro-automatico-de-localizadores-en-traccar-plan.md`
  summary: Implementar o confirmar con UX la vista compacta/móvil del inventario de Dispositivos; la columna `Traccar` se añadió en la tabla completa existente porque el repositorio no tiene vista compacta.
  evidence: La historia E07-S5 y `EXPERIENCE.md` piden la columna `Traccar` inmediatamente después de `Localizador` en la tabla completa y en la vista compacta; `InventoryPanel.tsx` solo renderiza una tabla completa (`devices-inventory-table`) desde E07-S1/S2. Se añadió la columna en la tabla existente y no se inventó una vista compacta fuera de alcance.

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-dispositivos/tickets/story-registro-automatico-de-localizadores-en-traccar-plan.md`
  summary: Cubrir con una prueba de runtime el arranque, intervalo de 60 s y limpieza en shutdown del job `devices-traccar-sync` en `apps/worker/src/index.ts`; por ahora solo hay verificación estática del wiring.
  evidence: La revisión señaló que ningún test importa `apps/worker/src/index.ts` para no ejecutar `main()` al importar. Se añadió una prueba estática que verifica `void devicesTraccarSync()`, el intervalo con `DEVICE_TRACCAR_SYNC_JOB_INTERVAL_SECONDS` y `clearInterval(devicesTraccarSyncTimer)`; la prueba runtime requeriría extraer/exportar el scheduler o el arranque del worker, fuera del alcance de E07-S5.

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-dispositivos/tickets/story-soporte-de-localizadores-fmc003-plan.md`
  summary: `OQ-E07-3` para el primer FMC003 físico sigue pendiente de prueba de humo real frente a Traccar fijado (`attributes.power` en voltios, `softwareVersion` e ignición configurada); no se marcó cumplida y no bloquea la construcción con datos sembrados.
  evidence: La historia E07-S6 y el contrato v1.2.0 la definen como compuerta operativa no bloqueante al recibir el primer FMC003; la suite de E07-S6 cubre los cinco pasos con telemetría sembrada y deja documentado que el FMC003 no entra a la cohorte Fase 1 ni a la captura FMC130/E08.

- source_plan: _bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/tickets/story-dispositivo-emparejado-y-hoja-de-ruta-sin-conexion-plan.md
  summary: E03-S1 deja para E03-S3 el envío de discardAcks y la sincronización completa por POST /api/v1/mobile/sync (eventos, puntos y GPS); la app ya aplica el descarte local hasta quantity y guarda los acuses en local_meta.pending_discard_acks.
  evidence: Fuera de alcance de E03-S1 según la historia y el contrato v1.1.0; la API de S1 expone emparejamiento, hoja de ruta, queue-status y administración de teléfonos, sin endpoint /mobile/sync, y la app deja la cola SQLite y el descarte listos para S3.
  resolved: 2026-12-25 — entregado por E03-S3: `POST /api/v1/mobile/sync` procesa `discardAcks[]`, puntos y eventos, y la app sincroniza la cola completa con acuses; cubierto por `e03-cola-gps-s3.test.ts` y las pruebas móviles de S3.

- source_plan: _bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/tickets/story-dispositivo-emparejado-y-hoja-de-ruta-sin-conexion-plan.md
  summary: Las rutas web /entregas (Evidencia) y /entregas/mostrador quedan como shell y guard por rol en E03-S1; su contenido operativo, imágenes autenticadas y captura en mostrador pertenecen a E03-S4.
  evidence: La historia E03-S1 solo exige dejar el shell, el guard y Teléfonos operativo; el contrato asigna Evidencia y Mostrador a E03-S4.
  resolved: 2026-12-25 — entregado por E03-S4: `/entregas` (Evidencia) y `/entregas/mostrador` operativos con imágenes autenticadas, captura en mostrador y consulta por rol; cubierto por `e03-mostrador-evidencia-s4.test.ts` y pruebas web de S4.

- source_plan: _bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/tickets/story-dispositivo-emparejado-y-hoja-de-ruta-sin-conexion-plan.md
  summary: La captura de firma/eventos de campo, la señal de cierre sugerido y la corrección de tripulación permanecen en E03-S2, E03-S5 y E03-S5 respectivamente; la app de S1 no captura entregas, GPS ni señal de cierre.
  evidence: Requisitos E03-REQ-22..45, 56..74 y 94..104 asignados por la historia a otras historias; en S1 solo se muestran hoja de ruta, estados de solo lectura, cola local y avisos de revocación/actualización.
  resolved: 2026-12-25 — obsoleto como diferido: E03-S2 entregó captura de firma/eventos, E03-S3 el GPS de respaldo y la sincronización, y E03-S5 la señal de cierre sugerido y la corrección de tripulación; cada historia conserva su alcance declarado.

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/tickets/story-firma-en-campo-nota-de-faltantes-y-evento-por-pedido-plan.md`
  summary: E03-S2 implementa solo eventos/firmas de campo en `POST /api/v1/mobile/sync`; el procesamiento de `points[]`, `closeSignals[]` y `discardAcks[]`, el GPS de respaldo, la sincronización de cola completa, el temporizador de reintento con backoff y el reporte posterior de cola pertenecen a E03-S3. La app reintenta automáticamente al guardar con señal, al recuperar conectividad y al abrir con conexión, además del reintento manual.
  evidence: La historia E03-S2 delimita el endpoint a firmas/eventos y deja la cola offline operativa, puntos GPS y cierre sugerido para S3; el endpoint acepta los arreglos vacíos de S3/S5 y responde resultados vacíos para ellos sin procesarlos.
  resolved: 2026-12-25 — entregado por E03-S3: `points[]`, `closeSignals[]`, `discardAcks[]`, GPS de respaldo, sincronización completa, temporizador con backoff y reporte de cola; la app reintenta al guardar, al recuperar conectividad, al abrir con conexión y de forma manual; cubierto por `e03-cola-gps-s3.test.ts` y `s3-gps-queue.test.tsx`.

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/tickets/story-firma-en-campo-nota-de-faltantes-y-evento-por-pedido-plan.md`
  summary: La evidencia web de campo de E03-S2 cubre tabla y detalle de solo lectura (incluida la ruta autenticada de imagen de firma y la lectura de `delivery_event_analysis_v`); la captura en mostrador, la subida/servicio de fotografía del documento, la UI completa de mostrador, el historial de correcciones de tripulación y la corrección de tripulación quedan para E03-S4/E03-S5.
  evidence: La historia asigna mostrador/foto/consulta completa a E03-S4 y corrección de tripulación a E03-S5; se adelantó la lectura y la imagen de firma porque la petición de la historia exige la evidencia de viaje/evento de campo para supervisor y dueño, sin implementar mostrador ni foto.
  resolved: 2026-12-25 — entregado por E03-S4 (mostrador, foto y UI completa) y E03-S5 (historial y corrección de tripulación); la vista de campo de S2 se conserva y amplió en `/entregas`.

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/tickets/story-firma-en-campo-nota-de-faltantes-y-evento-por-pedido-plan.md`
  summary: Las migraciones `202612260002_delivery_evidence.sql` y `202612260005_mobile_single_phone_and_clock_audit.sql` ya cubren tablas, CHECK, triggers append-only, vista `delivery_event_analysis_v` y auditoría de reloj de E03-S2; no se añadió migración nueva ni se editó una aplicada. La compuerta FMC130/E08 y `builder.ts` de E08 permanecen sin cambios (`deliveryEvent: null`).
  evidence: Revisión de las migraciones existentes y ciclo abajo/arriba/abajo/arriba ejercitado por `prepareDatabase` en la suite de integración; la ruta positiva de E08-REQ-26 sigue diferida para adopción aditiva futura.
  resolved: 2026-12-25 — las migraciones `202612260002`..`202612260005` cubren E03 sin editar aplicadas; la ruta positiva de `E08-REQ-26` sigue vigente en el ticket de backlog `story-adoptar-evidencia-de-e03-en-e08.md`, sin tocar la compuerta FMC130/E08.

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/tickets/story-firma-en-campo-nota-de-faltantes-y-evento-por-pedido-plan.md`
  summary: Diferidos no críticos de la revisión `bmad-review` de E03-S2: tras reiniciar la app, los pedidos ya sincronizados vuelven a mostrarse `Sin evento de entrega` porque el contrato no conserva historial completo en el teléfono (requiere proyección local o bandera en la hoja); el batch de más de 25 eventos o 10 firmas no se divide automáticamente y falta backoff temporal (E03-S3); los errores permanentes siguen sin flujo de resolución/descarte (E03-S3/S1); `SignaturePad` re-renderiza por cada movimiento táctil (optimización); y falta una prueba de montaje de `MobileApp` para el auto-sync en reconexión/arranque.
  evidence: `bmad-review` del 2026-12-25 sobre `2075925`; los parches críticos se aplicaron y verificaron, y estos puntos quedan documentados para las historias de cola offline/descarte o para endurecimiento posterior sin cambiar el contrato de E03-S2.
  follow_up: 2026-12-25 — el procesamiento por lotes y el backoff quedaron entregados en E03-S3; la persistencia local de eventos sincronizados y `SignaturePad` pasan a `story-deuda-menor-de-e03-refactor-y-s2.md`; el montaje de `MobileApp` a `story-humo-android-real-y-montaje-movil-de-e03.md`; los errores permanentes a `story-salida-contractual-para-errores-permanentes-de-cola.md`.
  resolved: 2026-12-26 — la app conserva los eventos sincronizados tras reinicio lógico mediante la proyección SQLite `synced_delivery_events` (migración `PRAGMA user_version` v4 que preserva colas/discardes/auditoría), sin reencolar ni marcar pendientes los ya sincronizados, y `SignaturePad` agrupa movimientos táctiles por cuadro vaciando pendientes al soltar/terminar/desmontar sin cambiar el trazo guardado; cubierto por `e03-local-history.test.tsx` y `signature-pad-coalescing.test.tsx`. El montaje de `MobileApp` y los errores permanentes siguen en sus tickets respectivos.

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/tickets/story-cola-offline-gps-de-respaldo-y-sincronizacion-plan.md`
  summary: La prueba de humo en dispositivo Android real del servicio de ubicación en primer plano (notificación visible, cadencia 60/300 s con pantalla bloqueada, permisos denegados/revocados, detención al cerrar/cancelar el viaje y encolado sin red) queda como verificación operativa pendiente del builder; la suite local simula `expo-location`/`TaskManager` y SQLite con `node:sqlite`.
  evidence: Supuesto de la historia E03-S3 y `AD-93`; `apps/mobile` usa `expo-location` ~58.0.24 y `expo-task-manager` ~58.0.17 con plugin Android de servicio en primer plano, pero las pruebas unitarias no pueden validar la notificación ni la ejecución en segundo plano reales.
  follow_up: 2026-12-25 — pendiente operativo en `story-humo-android-real-y-montaje-movil-de-e03.md`; incluye GPS en primer plano, backoff, cierre sugerido, cola sin red y conservación tras `426`.
  resolved: 2027-01-02 - humo Android real completado en Moto g56 5G/Android 16 con APK 1.0.1: REQ-01..REQ-07, REQ-10 y REQ-11 validados con evidencia real y servidor; hallazgo de permiso POST_NOTIFICATIONS corregido en 905f07b; ticket `story-humo-android-real-y-montaje-movil-de-e03.md` en done.

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/tickets/story-cola-offline-gps-de-respaldo-y-sincronizacion-plan.md`
  summary: Añadir en una iteración posterior una prueba de montaje de `MobileApp` que ejercite con temporizador simulado el reintento automático con backoff y la activación/detención del controlador GPS al cambiar `tripState`; hoy se cubren por lógica pura/controlador y pruebas de `syncDeliveryQueue`, sin montar la pantalla completa.
  evidence: La lógica de backoff (`nextSyncBackoffDelayMs`), el controlador `GpsCaptureController` y la sincronización iterativa están cubiertos por pruebas unitarias y de componentes; el cableado de efectos de `MobileApp` con proveedor GPS inyectado no tiene aún prueba de montaje interactiva.
  follow_up: 2026-12-25 - pendiente en `story-humo-android-real-y-montaje-movil-de-e03.md`.
  resolved: 2026-12-29 - cubierto por `apps/mobile/test/story-humo-montaje-movil.test.tsx` con montaje de `MobileApp`, temporizador simulado y proveedor GPS inyectado (backoff 15/30/60/300 s y activación/detención del GPS al cambiar `tripState`); el humo en dispositivo Android real sigue pendiente de Operación/QA.

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/tickets/story-cola-offline-gps-de-respaldo-y-sincronizacion-plan.md`
  summary: Persistir de forma autónoma los fixes GPS en la tarea headless de TaskManager (`geokontrol-gps-backup`) cuando Android recrea el proceso y el listener en memoria aún no está registrado; hoy el controlador detiene servicios huérfanos y reporta errores de tarea, pero un fix recibido antes de montar la app se ignora.
  evidence: Hallazgo adversarial de la revisión E03-S3 2026-12-25 (`apps/mobile/src/location/gpsTask.ts`); resolverlo exige abrir SQLite/SecureStore dentro del ejecutor de la tarea o persistir un buffer durable de fixes, lo que conviene validar con la prueba de humo en dispositivo Android real ya diferida.
  follow_up: 2026-12-29 - parte automatizada resuelta en `gpsTask.ts` y `gpsBuffer.ts` (`gps_fix_buffer`, migración SQLite `PRAGMA user_version` v5, vaciado idempotente a `queue_items` y aviso durable de error) y cubierta por `apps/mobile/test/headless-gps-task.test.tsx` con almacenamiento simulado; la validación en proceso Android real sigue abierta en el checklist de humo de `story-humo-android-real-y-montaje-movil-de-e03.md` (REQ-10).
  resolved: 2027-01-02 - validado en Android real: task `geokontrol-gps-backup` persistió fix 2027-01-02T06:30:51.642Z sin app montada tras matar el proceso; la app lo drenó al abrir y sincronizó sin duplicados (headless_window_points=1, 106/106 únicos).

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/tickets/story-mostrador-uj-1a-y-consulta-de-evidencia-plan.md`
  summary: Agrupar «Pedidos cubiertos» por parada en /entregas/mostrador; el contrato v1.1.0 de CounterEligibleTrip.orders no incluye parada ni secuencia, por lo que la UI lista los pedidos con folio y estado actual.
  evidence: La historia pide casillas agrupadas por parada (E03-UJ-2 paso 2), pero `CounterEligibleOrder` solo expone orderId, erpFolio, orderStatus, hasEvent, eligible y reason; agrupar requiere ampliar el DTO/contrato o añadir stops al endpoint de elegibilidad. No bloquea la captura ni la asignación de eventos.
  follow_up: 2026-12-25 - pendiente en `story-endurecer-mostrador-y-elegibles-de-e03.md`.
  resolved: 2026-12-26 - `CounterEligibleOrder` expone `customerName`, `tripStopId`, `stopSequence` y `stopLabel`; `CounterCapturePanel` agrupa por parada en orden de secuencia y el contrato v1.2.0 (`AD-94`, `AD-95`) y las pruebas web/API lo cubren.

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/tickets/story-mostrador-uj-1a-y-consulta-de-evidencia-plan.md`
  summary: Adoptar de forma aditiva en E08 la referencia de evidencia de E03 (`evidenceReference` / `DeliveryEventForAnalysis`) y dejar de escribir `deliveryEvent=null` en `apps/api/src/analysis/builder.ts`.
  evidence: E03-S4 expone el evento de mostrador y campo en `delivery_event_analysis_v` y en `DeliveryEventForAnalysis` con `occurredAt`, canal, tipo y referencia `firma:<id>|foto:<id>`, pero la historia prohíbe tocar E08 y `builder.ts` sigue con `deliveryEvent=null`; la adopción es un cambio posterior de E08 sin tocar la compuerta FMC130.
  follow_up: 2026-12-25 — pendiente en `story-adoptar-evidencia-de-e03-en-e08.md`, cuando se aborde el endurecimiento de E08 y sin tocar la compuerta FMC130/E08.
  resolved: 2026-12-26 - `loadStops` de E08 lee en solo lectura `delivery_event_analysis_v` acotado al viaje y sus pedidos, mapea con `DeliveryEventForAnalysis`/`toAnalysisDeliveryEvent` y puebla `orders[].deliveryEvent` y el campo hermano `orders[].evidenceReference` (`firma:<id>|foto:<id>|null`); la ausencia no marca incompleto y el contrato E08 v1.1.0, `packages/core`, `packages/analysis` y las pruebas de PostgreSQL 18 cubren campo, mostrador, ausencia, resumen antiguo y congelamiento. Sin migración nueva ni cambios a la compuerta FMC130/E08; la captura real de traza de E07 sigue diferida en este archivo.

- source_plan: `_bmad-output/backlog/story-adoptar-evidencia-de-e03-en-e08-plan.md`
  summary: Reencolar automáticamente el resumen de análisis cuando se inserta un evento de entrega de E03 en un viaje cerrado no congelado.
  evidence: La adopción lee `delivery_event_analysis_v` al reconstruir el resumen y `analysis_calculator_version = 2` cubre el backfill de resúmenes no congelados existentes; sin embargo no hay trigger sobre `delivery_events` ni un `requested_reason='evidencia'`, y añadirlo requiere migración nueva y/o tocar la inserción de E03 (eventos de campo y captura de mostrador), fuera del alcance de este ticket (sin migración y sin cambios a E03). Hasta entonces un evento posterior aparece al reconstruir el resumen por otra señal o reconciliación explícita.

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/tickets/story-mostrador-uj-1a-y-consulta-de-evidencia-plan.md`
  summary: Limpieza/retención de fotografías de mostrador huérfanas: `POST /counter/photos` inserta en una tabla inmutable antes de `POST /counter` y una captura fallida o abandonada deja un BYTEA sin borrado posible.
  evidence: El contrato mantiene la foto separada de la captura, sin endpoint de borrado, y los triggers impiden DELETE; se difiere una política de estado pendiente/expiración o limpieza controlada sin cambiar la inmutabilidad de la evidencia referenciada.
  follow_up: 2026-12-25 - pendiente en `story-endurecer-mostrador-y-elegibles-de-e03.md`.
  resolved: 2026-12-26 - migración `202612260006_counter_hardening.sql` y API implementan estados `pendiente`/`referenciada`/`expirada`, vencimiento 24 h, purga lógica oportunista `delivery_document_photos_purge_expired(100)` con metadatos/SHA conservados y bloqueo total de cambios en fotos referenciadas; probado contra PostgreSQL.

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/tickets/story-mostrador-uj-1a-y-consulta-de-evidencia-plan.md`
  summary: Endurecer la política de reutilización de la misma imagen por SHA-256 y la idempotencia de `POST /counter` ante respuesta perdida.
  evidence: El contrato v1.1.0 prohíbe reutilizar una `photoId` ya referenciada y permite reintentar el mismo `photoId` si la captura falló, pero no define unicidad por huella ni clave de idempotencia; el cliente puede subir los mismos bytes como nueva foto tras un fallo de respuesta y la UI ya obliga a elegir otro archivo tras `DELIVERY_PHOTO_ALREADY_USED`.
  follow_up: 2026-12-25 - pendiente en `story-endurecer-mostrador-y-elegibles-de-e03.md`.
  resolved: 2026-12-26 - `POST /counter/photos` reutiliza la foto pendiente por SHA-256 (`200 reused:true`) y rechaza la referenciada (`409 DELIVERY_PHOTO_ALREADY_USED` con `existingPhotoId`); `POST /counter` es idempotente por `requestId` (`200 duplicate:true` / `409 COUNTER_CAPTURE_ID_CONFLICT`) con respuesta previa almacenada y prueba de replay tras congelar el viaje.

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/tickets/story-mostrador-uj-1a-y-consulta-de-evidencia-plan.md`
  summary: Acotar y paginar `GET /api/v1/deliveries/counter/eligible-trips` y añadir cliente/referencia por pedido a `CounterEligibleOrder`.
  evidence: El contrato v1.1.0 no define ventana de fechas, límite ni cursor para elegibles, y `CounterEligibleOrder` solo trae folio, estado, `hasEvent`, `eligible` y motivo; la selectora y la agrupación por parada quedan limitadas por el contrato actual.
  follow_up: 2026-12-25 - pendiente en `story-endurecer-mostrador-y-elegibles-de-e03.md`.
  resolved: 2026-12-26 - `GET /counter/eligible-trips` acepta `from`/`to` (últimos 7 días por defecto, máximo 31), `limit` 1..200, cursor UUID, orden de evidencia, `counts.total`, `nextCursor` y campos de cliente/parada/secuencia; UI con ventana, paginación y pruebas de validación/paginación.

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/tickets/story-mostrador-uj-1a-y-consulta-de-evidencia-plan.md`
  summary: Serializar de forma total un veredicto insertado o una cancelación concurrente con la captura en mostrador y optimizar las lecturas/inserciones por lote.
  evidence: Los `FOR SHARE` sobre `trips`, `trip_verdicts` y `orders` serializan filas existentes y la prueba de congelamiento concurrente pasa, pero una inserción concurrente de `trip_verdicts` o de cancelación de parada sin bloqueo de la fila del viaje requeriría constraint trigger o acuerdo con E05/E02; el bucle por pedido mantiene 2N+1 viajes a BD dentro de la transacción.
  follow_up: 2026-12-25 - pendiente en `story-endurecer-mostrador-y-elegibles-de-e03.md`.
  resolved: 2026-12-26 - `trip_verdicts_serialize_counter` bloquea la fila de `trips` y la captura mantiene locks fijos con `trips FOR SHARE`, validación por lote `FOR SHARE OF o,s,tso`, inserción de eventos en una sola consulta y advisory locks agrupados; pruebas reales de concurrencia con veredicto insertado, cancelación de viaje/pedido y conteo constante de consultas respecto a N.

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/tickets/story-mostrador-uj-1a-y-consulta-de-evidencia-plan.md`
  summary: Endurecer validación estructural de imágenes (más allá de la firma mágica), añadir timeout/abort a subida y captura, servir fotos con blob URL/thumbnails y refrescar elegibles tras rechazos 409.
  evidence: El contrato exige firma mágica JPEG/PNG/WebP, que la implementación ya valida, pero no decode de dimensiones/chunks ni límites de espera; la caché por `photoId` evita descargas repetidas y el resto son endurecimientos de UX/rendimiento no bloqueantes.
  follow_up: 2026-12-25 - pendiente en `story-endurecer-mostrador-y-elegibles-de-e03.md`.
  resolved: 2026-12-26 - parser estructural puro JPEG/PNG/WebP con límites 10 MiB/12 000 px/100 000 000 px y `400 DELIVERY_PHOTO_INVALID`; web con timeout/abort 60 s/30 s, requestId estable, refresco tras 409, limpieza de foto rechazada conservando selección y blob URL cacheada/revocada con fallback data URL.

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/tickets/story-cierre-sugerido-del-operador-y-correccion-de-tripulacion-ya-ocurrida-plan.md`
  summary: Prueba de humo en dispositivo Android real de la acción de cierre sugerido (confirmación en línea, encolado sin red, sincronización y resultado) y de la conservación de cola/hoja tras `426 APP_UPDATE_REQUIRED`; la suite local cubre el componente, la lógica de cola y `syncDeliveryQueue` con SQLite encapsulado.
  evidence: El contrato exige operación real sin señal y confirmación explícita que no cierra el viaje; las pruebas de `apps/mobile` no pueden validar el binario Android, la red física ni el evento de actualización en tienda.
  follow_up: 2026-12-25 — pendiente en `story-humo-android-real-y-montaje-movil-de-e03.md`.

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/tickets/story-cierre-sugerido-del-operador-y-correccion-de-tripulacion-ya-ocurrida-plan.md`
  summary: Añadir una prueba de montaje de `MobileApp` que ejercite el flujo completo de cierre sugerido (guardar en cola, refrescar contadores, sincronizar y mostrar el resultado terminal desde `local_meta` en hoja y cola).
  evidence: Hoy se prueban por separado `enqueueCloseSignalLocally`, `syncDeliveryQueue`, `CloseSignalPanel` y `RouteSheetScreen`; el cableado de estado de `MobileApp` con `refreshLocal`/`runSync` no tiene montaje interactivo, igual que el montaje general ya diferido para E03-S3.
  follow_up: 2026-12-25 - pendiente en `story-humo-android-real-y-montaje-movil-de-e03.md`.
  resolved: 2027-01-02 - validado en Android real: cierre sugerido en línea y sin red mostró `no procede` sin cerrar el viaje; 426 APP_UPDATE_REQUIRED conservó cola y hoja y sincronizó al reintentar.
  resolved: 2026-12-29 - cubierto por `apps/mobile/test/story-humo-montaje-movil.test.tsx` con montaje de `MobileApp` en línea y sin red hasta el resultado terminal `aceptada`/`no_procede` en hoja y cola, sin cerrar el viaje; el humo en dispositivo Android real sigue pendiente de Operación/QA.

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/tickets/story-cierre-sugerido-del-operador-y-correccion-de-tripulacion-ya-ocurrida-plan.md`
  summary: Definir con producto una salida para una señal de cierre sugerido con error permanente (`CLOSE_SIGNAL_TIME_IN_FUTURE`, `SYNC_ITEM_ID_CONFLICT` o payload local inválido) que hoy se conserva en cola y solo ofrece `Reintentar` con el mismo id/hora, sin forma contractual de reemplazarla sin descarte del supervisor.
  evidence: Revisión E03-S5 2026-12-25; el contrato prohíbe descarte silencioso en la app y solo modela `Reintentar`, pero un error permanente de reloj no se resuelve reintentando el mismo `capturedAt`.
  follow_up: 2026-12-25 - pendiente en `story-salida-contractual-para-errores-permanentes-de-cola.md`.
  resolved: 2026-12-26 - instrucción explícita `scope='elemento'` del supervisor con autor, hora, motivo e id/tipo/error, inventario reportado, entrega en canje/route-sheet/sync, acuse por elemento, reemplazo UUIDv7 auditado append-only y clasificación permanente/transitoria sin descarte silencioso (E03 v1.3.0, AD-85/AD-86, migración 202612260007).

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/tickets/story-cierre-sugerido-del-operador-y-correccion-de-tripulacion-ya-ocurrida-plan.md`
  summary: Si arquitectura endurece el contrato v1.1.0 de la señal, alinear la prueba de corralón con la compuerta completa de regreso de E05 (salida posterior a `started_at` y anclaje temporal del viaje); la implementación actual sigue literalmente las validaciones listadas en `contract.yaml` (ventana, radio, `classifyPreferred` y `closeGateAt`).
  evidence: Revisión adversarial E03-S5 2026-12-25; `close_signal_processing.validations` no exige salida del corralón ni cota inferior distinta de la ventana, y el mandato de la historia prohíbe tocar reglas de E05.
  follow_up: 2026-12-25 — pendiente en `story-decisiones-de-costura-e03-e05-e02.md`.
  resolved: 2026-12-26 — `evaluateCloseSignal`/`processCloseSignal` exigen `started_at`, salida vía `hasCorralonExit` y prueba preferida anclada al viaje estrictamente antes de la compuerta; `sin_prueba_corralon` cubre las ausencias sin motivo nuevo (AD-89, E03 v1.3.0).

- source_plan: `_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/tickets/story-cierre-sugerido-del-operador-y-correccion-de-tripulacion-ya-ocurrida-plan.md`
  summary: Evaluar si la corrección de tripulación debe ser no-op cuando operador, ayudantes y motivo no cambian; hoy cada `PATCH /crew` válido inserta un `crew_corrected` append-only con `previous` y `next` idénticos.
  evidence: Revisión adversarial E03-S5 2026-12-25; el contrato pide registrar cada corrección con autor/hora/valores, pero no define un rechazo o no-op explícito para envíos sin cambio real.
  follow_up: 2026-12-25 — pendiente en `story-decisiones-de-costura-e03-e05-e02.md`.
  resolved: 2026-12-26 — `PATCH /crew` rechaza con 409 `TRIP_CREW_NO_CHANGE` sin evento ni escritura cuando operador y conjunto de ayudantes no cambian tras normalizar; `reason` solo se guarda con cambio real (AD-90, E02 v1.2.0).

- source_plan: `_bmad-output/backlog/story-salida-contractual-para-errores-permanentes-de-cola-plan.md`
  summary: Validar en dispositivo Android real la UI de errores permanentes/transitorios, el descarte explícito por elemento entregado por el supervisor y la captura de reemplazo auditado con UUIDv7 nuevo, con y sin conexión.
  evidence: Las suites locales cubren SQLite encapsulado, componentes y sincronización con mocks, pero no el binario Android ni la red física; el contrato exige operación sin conexión y conservación de acuses.
  follow_up: 2026-12-26 - pendiente en `story-humo-android-real-y-montaje-movil-de-e03.md`.

- source_plan: `_bmad-output/backlog/story-deuda-abierta-de-e02-documentacion-pruebas-y-refactor-plan.md`
  summary: Sincronizar la proyección HTML de la arquitectura de E02 (`arch-epic-agrupacion-y-asignacion.html`) con el Markdown `v1.3.0` y el contrato `v1.2.0`, incluida la resolución de `INV-3` por `E05`.
  evidence: El HTML conserva el banner y pie `v1.2.0 / contract v1.1.0` (2026-12-25) y la fila `E05` sin `arranque_sin_telemetria`; el Markdown canónico ya está en `v1.3.0`/contrato `v1.2.0`. Queda fuera del ticket de documentación porque el cambio de ese ticket se limita a Markdown.
  follow_up: 2026-12-28 - pendiente de ticket de sincronización de la proyección HTML de arquitectura E02.

- source_plan: `_bmad-output/backlog/story-deuda-abierta-de-e02-documentacion-pruebas-y-refactor-plan.md`
  summary: Actualizar los mockups aprobados de E02 (`despacho-supervisor.html`, `despacho-lofi.html`) para retirar `＋ Nuevo viaje` y reflejar `Registrar salida` y `＋ Viaje solo de carga`.
  evidence: Los prototipos aún muestran `＋ Nuevo viaje`; `EXPERIENCE.md` §Visual References ya declara la enmienda de la historia 2.5 y que prevalece el contrato de experiencia sobre los mockups. Se difiere el redibujo visual para no mezclar documentación con prototipos HTML.
  follow_up: 2026-12-28 - pendiente de ticket de actualización de mockups E02.
