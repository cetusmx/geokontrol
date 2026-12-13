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
  summary: Los timeouts de prueba de `apps/api` y `apps/web` quedaron globales en 30 s por la lentitud de la máquina, con `asyncUtilTimeout` de 5 s en la web.
  evidence: `apps/api/vitest.config.ts` y `apps/web/vitest.config.ts` subieron el `testTimeout` y `apps/web/test/setup.ts` el `asyncUtilTimeout`; los fallos observados fueron timeouts del mostrador bajo carga, no aserciones. Conviene moverlos a los `describe` que los necesitan y corregir los comentarios, que aún hablan de 15 s.


