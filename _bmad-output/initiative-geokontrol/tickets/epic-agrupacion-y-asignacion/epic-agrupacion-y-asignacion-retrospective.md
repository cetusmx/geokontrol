---
epic: epic-agrupacion-y-asignacion
date: 2026-12-10
verdict: accepted-with-open-items
criteria: declared
headless: false
---

# Retrospectiva — E02: Agrupación y asignación

## Epic summary

- **Épica revisada:** [`epic-agrupacion-y-asignacion.md`](epic-agrupacion-y-asignacion.md) (`E02`, capacidad `CAP-2`, `OKR-1`, riesgo `medium`).
- **Tickets y estado actual (`tickets.py status`), en orden de construcción:**
  - `2.1` *Consola de despacho* — `status: done`, riesgo `medium`, `covers: E02-REQ-01..08`.
  - `2.2` *Armado de viaje con ruta y tiempos* — `status: done`, riesgo `high`, `covers: E02-REQ-06, 09..22, 28, 36, 41, 52, 53`.
  - `2.3` *Tripulación, disponibilidad y publicación* — `status: done`, riesgo `medium`, `covers: E02-REQ-37..40, 42`.
  - `2.4` *Paradas especiales: carga, comida y almacén* — `status: done`, riesgo `medium`, `covers: E02-REQ-31..35, 47..51`.
  - `2.5` *Vida del viaje y cancelación* — `status: done`, riesgo `high`, `covers: E02-REQ-23..27, 29, 30, 43..46, 54`.
- **Tickets en `built`:** ninguno. Los cinco cerraron por `tickets.py mark 2.5 done` (2026-12-10) y sus planes llevan `status: done`.
- **Estado documental (2026-12-28):** el contrato E02 `v1.2.0` y la arquitectura `v1.3.0` están vigentes; `INV-3` quedó resuelto por `E05` (ver `INV-3` en Findings).
- **Tickets sin terminar (`pending_tickets`):** ninguno (`[]`). La épica se revisó completa.
- **Cobertura (`tickets.py trace`):** `refined: true`; `54/54` requisitos (`E02-REQ-01..54`) cubiertos, `0` `uncovered_ids`, `0` `parked_ids`, `0` `dangling_covers`, `0` `dangling_invariants`, `0` `covers_drift`. `OKR-1` mapeado por `E02-REQ-19` y `E02-REQ-28` en `2.2` y reclamado también por `2.3`; sin OKRs sin mapear. Siete invariantes declarados (`INV-3`, `INV-10`, `INV-11`, `INV-12`, `INV-13`, `INV-15`, `INV-19`). El `context` incompleto de los planes `2.3` (sin `despacho-supervisor.html`) y `2.4` (sin `despacho-lofi.html`), ambos citados en [tickets/tickets.toml](tickets/tickets.toml), quedó cerrado el 2026-12-28 por el ticket de documentación E02: ambos planes ya declaran sus mockups y `tickets.py trace` queda `clean: true` con `missing_context: []`.
- **Rangos Git por plan (`baseline_revision` + `git_evidence.py`):**
  - `2.1`: `a132081..e233c64` — `3` commits (`2fcb271` consola, `bbf4a6e` cierre de tablero, `e233c64` refinar S2), `0` merges, sin `binary_revisions`.
  - `2.2`: `e233c64..56f9a7e` — `3` commits (`e162da6` armado, `2c3c934` cierre de tablero, `56f9a7e` refinar S3), `0` merges.
  - `2.3`: `56f9a7e..e046888` — `1` commit (`e046888` tripulación), `0` merges.
  - `2.4`: `e046888..b3ae737` — `4` commits (`b174772` paradas especiales, `96d818e` fix de tramos, `a2ca356` cierre de tablero, `b3ae737` refinar S5), `0` merges.
  - `2.5`: `b3ae737..HEAD` (rango inferido, corte en `5c14c8f`) — `7` commits (`9b2d1d0` vida del viaje, `3cf2b94`, `6e641f4`, `0cd0597`, `db6d80e`, `ed8e3a6` integración, `5c14c8f` ticket 2.3), `0` merges.
  - Los cortes de rango incluyen el commit de refinamiento de la historia siguiente; se atribuyen al rango donde caen y se restan de su volumen en los agregados.
- **Inventario de evidencia:** leídos el archivo de épica, los cinco archivos de historia, los cinco planes, [la espina de la épica](arch-epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion.md), [el contrato](arch-epic-agrupacion-y-asignacion/contract.yaml), [la experiencia de la épica](ux-epic-agrupacion-y-asignacion/EXPERIENCE.md), el [PRD de la épica](prd-epic-agrupacion-y-asignacion/prd-epic-agrupacion-y-asignacion.md), el [memlog de la épica](.memlog.md), [`deferred-work.md`](../../deferred-work.md), la [retrospectiva de E01](../epic-pedido-con-pin-verificado/epic-pedido-con-pin-verificado-retrospective.md), el flujo de CI (`.github/workflows/ci-cd.yml`) y el historial de ejecuciones de CI del repositorio.
- **Brechas de evidencia:** no hay registros de sesión fuera de los `Review Triage Log` de los planes; no se abrió un navegador (los flujos web se leyeron en las pruebas de `apps/web`); la pila Compose local respondió, pero sus imágenes preceden a los commits finales de la épica, así que sirve como humo de pila y no como evidencia del HEAD.

## Findings

### Aggregate views (E02 completo)

- **Architecture delta — limpio, con una excepción de capas.** Las dependencias nuevas viven en `apps/api/src/dispatch/` (`plan.ts`, `reservations.ts`, `shipments.ts`, `board.ts`, `geo.ts`) y en `apps/web/src/pages/dispatch/`; no hay ciclos y las rutas importan de sus módulos. La excepción: [`catalog-routes.ts`](../../../../apps/api/src/dispatch/catalog-routes.ts#L6) importa `loadCatalogs` de [`trips.ts`](../../../../apps/api/src/dispatch/trips.ts#L112), es decir, las lecturas de catálogos y de parámetros del despacho (`loadDispatchSettings`, [`trips.ts:69`](../../../../apps/api/src/dispatch/trips.ts#L69)) viven en el módulo de viajes y las consumen otras rutas. *Disposición:* **defer** (se resuelve al dividir el módulo).
- **God-class / crecimiento de archivos.** [`trips.ts`](../../../../apps/api/src/dispatch/trips.ts) quedó en **2,972 líneas con 42 funciones** y nueve intereses: parámetros de empresa, catálogos, planificación, reservas, guardado, listado, tripulación, vida del viaje y cancelaciones. Tres sesiones distintas le sumaron: `+1,211` en `2.2`, `+180/-6` en `2.3` y `+1,444/-84` en `2.5`. [`DispatchPage.tsx`](../../../../apps/web/src/pages/DispatchPage.tsx) quedó en **2,386 líneas** con `+2,723/-337` repartidos en cuatro historias. Las pruebas crecieron en espejo: `dispatch-trips.test.ts` **4,260 líneas** (`+4,300/-40`), `api.integration.test.ts` **3,488** (`+2,185/-1`), `dispatch.test.tsx` **2,465** (`+2,509/-44`). Ningún commit por separado lo muestra: es la suma de la épica. *Disposición:* **defer** a un ticket de refactor propio, con la misma lección que dejó E01 (acción 9 de su retrospectiva) y sin resolver.
- **Duplication map — dos casos reales.**
  1. La regla de «qué versión de ruta es la vigente» vive ahora en dos lenguajes: el respaldo en TypeScript de `loadCurrentRoute` ([`trips.ts`](../../../../apps/api/src/dispatch/trips.ts)) y el `ORDER BY is_current DESC, version DESC` del `LEFT JOIN LATERAL` del listado, añadido el 2026-12-10 para que la fila y el detalle no discrepen. *Disposición:* **accept** — se prefiere duplicar una cláusula de orden a reescribir el detalle del listado, y queda escrito aquí para no re-flagarlo.
  2. Frontera de error de mapa duplicada: [`pages/dispatch/MapErrorBoundary.tsx`](../../../../apps/web/src/pages/dispatch/MapErrorBoundary.tsx) nuevo frente a `CompanyMapErrorBoundary` en [`AdminCompanyPage.tsx:7-21`](../../../../apps/web/src/pages/AdminCompanyPage.tsx#L7-L21), que E01 ya había pedido unificar. *Disposición:* **defer** con la extracción del mapa compartido.
- **Pattern divergence.** Menor: `TRIP_UNIT_IMMUTABLE` viaja con `fields` mientras el diseño reserva `fields` para los errores de ocupación ([`arch-epic…md:158`](arch-epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion.md#L158)). No rompe nada: la UI muestra el mensaje. *Disposición:* **accept**.
- **Spec-to-implementation reconciliation.**
  - **El contrato no recibió los desvíos que el memlog da por absorbidos.** El [`.memlog.md:25`](.memlog.md#L25) dice que el contrato de la épica «suma cuatro puntos»; al cierre del 2026-12-10 en [`contract.yaml`](arch-epic-agrupacion-y-asignacion/contract.yaml) no aparecía `SHIPMENT_CHANGED`, el bloque `TripStop` ([`contract.yaml:219`](arch-epic-agrupacion-y-asignacion/contract.yaml#L219)) no declaraba `shipmentIds` aunque la API lo devuelve ([`packages/core/src/schemas.ts:912`](../../../../packages/core/src/schemas.ts#L912)), y `crew-availability` no aparecía; `STOP_SEQUENCE_CONFLICT` y `ROUTE_UNAVAILABLE` sí estaban declarados. *Disposición:* **resuelto en contrato `v1.2.0`** (2026-12-26, documentado el 2026-12-28): el contrato ya declara `SHIPMENT_CHANGED`, `shipmentIds`, `crew-availability` y el `400 VALIDATION_ERROR` del cursor del listado.
  - **Las enmiendas de UX quedaron reflejadas (ticket de documentación E02, 2026-12-28).** [`EXPERIENCE.md`](ux-epic-agrupacion-y-asignacion/EXPERIENCE.md) ya documenta `Registrar salida` como cuarta acción del drawer y retira `＋ Nuevo viaje` de `Viajes` y del armado (`＋ Viaje solo de carga` en `Envíos`); el [`.memlog.md:26`](.memlog.md#L26) ya había encargado esa alineación a UX. *Disposición:* **resuelto** por ese ticket.
  - **`INV-3` — decisión del supervisor.** La salida manual deja decisión con autor y hora (`dispatch_events:trip_started` y `trips.started_by`, `2.5`); la costura por telemetría no escribe evento porque `author_id` es `NOT NULL` y no hay persona, y el aviso derivado del tablero, que se dispara a los veinte minutos, no registra decisión alguna. Leído literal, el invariante se cumple —un viaje que arranca por telemetría sí trae su primer punto—, y el caso «viaje que nunca reporta» quedó pendiente en E02 y **resuelto por `E05`** (documentado el 2026-12-28). *Disposición:* **accept** con la lectura escrita aquí y con la resolución de `E05`: la alerta `arranque_sin_telemetria` de E05 se abre cuando el viaje arranca sin punto válido en los treinta minutos previos y el supervisor la resuelve con `POST /api/v1/telemetry/alerts/:id/resolve` (`atendido` → `resuelta`, `falso_positivo` → `descartada`), que guarda `resolved_by`, `resolved_at` y `resolution_note` (la nota es opcional y queda nula si se omite); un punto válido dentro de los treinta minutos siguientes al arranque la resuelve automáticamente con autor nulo y lo indica en la nota.
  - **`E02-REQ-46` con el viaje en curso.** «Eliminarla y recalcular la ruta» se cumple solo con el viaje `asignado`; con `en_curso` se retira el pedido, se borra la parada y el plan no se reescribe ([`epic…md:159`](epic-agrupacion-y-asignacion.md#L159)). Es desvío aceptado por el dueño y ya está en las Notas de la épica: queda registrado aquí para que las próximas retrospectivas dejen de marcarlo.
  - **`OKR-1` sin instrumentación propia.** `2.2` y `2.3` se declaran habilitadores (`KR-1.1` se mide con prueba cronometrada semanal y `KR-1.2` con veredicto de continuidad al cierre); la épica no deja métrica automática porque la medición es de `E05`/`E06`. *Disposición:* **accept**.

### Verification-gap lens (enfoque pedido por el dueño)

- **Cuatro historias cerraron sin corrida de verificación registrada, y la quinta no tenía pruebas que correr.** Los planes de `2.1` a `2.4` declaran el comando de PostgreSQL como «expected» y no registran resultado; los commits `bbf4a6e`, `2c3c934` y `a2ca356` las marcaron hechas. En `2.5` la tarea de integración estaba tildada sin pruebas y se destildó ([plan de `2.5`, triage](./tickets/story-vida-del-viaje-y-cancelacion-plan.md#L245)); no existía ninguna prueba `E02-S5` en el archivo hasta `ed8e3a6`. *Disposición:* **fix now** (proceso), sin acusar a `2.1`–`2.4` de no haber ejecutado nada: ver el punto siguiente. **Actualización (2026-12-28):** los planes 2.1..2.5 ya registran ejecutor y resultado de la verificación; el carácter tardío del registro se conserva como lección.
- **CI sí ejecutaba la suite contra PostgreSQL y era verde.** El flujo [`.github/workflows/ci-cd.yml`](../../../../.github/workflows/ci-cd.yml#L17) levanta `postgres:18-alpine` como servicio y corre `@geokontrol/api` con `TEST_DATABASE_URL` ([`ci-cd.yml:65`](../../../../.github/workflows/ci-cd.yml#L65)). Las ejecuciones de CI de los envíos de E02 terminaron en `success`: `2fcb271`, `e162da6`, `b174772`, `96d818e`, `a2ca356`, `ed8e3a6` y `5c14c8f`. Es decir: `2.1`–`2.4` tenían evidencia de ejecución fuera del ticket, y `2.5` no la tenía hasta la corrida de hoy (12/12). El defecto es de **registro**, no de ejecución, salvo en `2.5`, donde el hueco era real.
- **`pnpm test` en verde puede significar «no se probó contra la base».** La corrida de hoy informa `api` con `74` verdes y `12` omitidas: la suite de integración se salta sin `TEST_DATABASE_URL`. Un cierre de historia que se apoye en `pnpm test` local lee «verde» donde no se ejecutó lo único que toca PostgreSQL. *Disposición:* **fix now** (proceso) — que el omitido sea ruidoso en local.
- **La suite de integración no es ejecutable por historia.** Las filas de `2.3` viven dentro del `it` de `2.2` ([`api.integration.test.ts:2064`](../../../../apps/api/test/api.integration.test.ts#L2064)) y la prueba de `2.4` se autentica con usuarios creados por un `it` anterior, así que falla si se corre sola (triage del plan de `2.4`, línea 162). *Disposición:* **fix now** (dev/QA): cada historia con sus propias fixtures.

### Diff-scope review (alcance acotado, declarado)

No se volvió a correr `bmad-review` sobre el rango completo de la épica: cada historia ya pasó lente `quick` con su `Review Triage Log`, y la `2.5` pasó además la auditoría de tres lentes. El alcance de esta retrospectiva fueron las **costuras entre historias**, que ninguna sesión vio completas, revisadas en línea contra el código:

- **Un solo camino de reemplazo de paradas:** `updateTripStops` y `concludeCancellation` usan `replaceTripStops` ([`trips.ts:2001`](../../../../apps/api/src/dispatch/trips.ts#L2001)) y ambas versionan la ruta por `insertRouteVersion`. Sin divergencia.
- **Una sola validación de ayudantes:** el guardado y `updateTripCrew` ([`trips.ts:2371`](../../../../apps/api/src/dispatch/trips.ts#L2371)) comparten `loadAssistantsForSave`; el tope de cinco y los activos se validan igual en los dos caminos. Sin divergencia.
- **Un solo escritor del aviso resuelto y de la baja de asignación:** `resolvePendingNotices` ([`trips.ts:2059`](../../../../apps/api/src/dispatch/trips.ts#L2059)) y `assignment_cancelled` aparecen una vez cada uno y los comparten anulación y conclusión. Sin duplicado.
- **Resultado:** de las costuras revisadas, ninguna divergió. Lo que no se revisó con lente propia son los hunks internos de cada historia, ya cubiertos por sus revisiones.

## Behavior verification

- **Suites:** `pnpm test` — `core` 17/17, `api` 74 verdes y 12 omitidas sin `TEST_DATABASE_URL`, `web` 62/62. `pnpm typecheck` y `pnpm build` sin errores.
- **Contra PostgreSQL 18 real:** la suite `api.integration.test.ts` completa, con las doce pruebas en verde en dos corridas seguidas contra un `postgres:18-alpine` desechable, incluida la nueva `E02-S5` con las diez filas de `Verification` de esa historia.
- **CI:** siete ejecuciones verdes para los envíos de E02, con el servicio de PostgreSQL y la suite de integración dentro del trabajo.
- **Humo de pila:** el `proxy` local responde `200` en `/` y `{"status":"ok"}` en `/health`; `/api/v1/health` no existe y responde `401` por el guardia de sesión. *Caveat registrado:* las imágenes en ejecución preceden a los commits de hoy, así que el humo prueba la pila, no el HEAD de la épica.
- **No ejercitado:** ningún flujo en navegador. Lo web descansa en las pruebas de `apps/web` sobre jsdom; el mapa de Google, el sondeo de treinta segundos y el drawer no se vieron en un navegador real en esta retrospectiva.

## Previous-retro follow-through

Retrospectiva previa: [E01](../epic-pedido-con-pin-verificado/epic-pedido-con-pin-verificado-retrospective.md), `verdict: accepted-with-open-items`. Sus acciones, una por una:

1. **`ordersLoading` bloqueado al abortar con `silent: true` y guardia de fila en vuelo** — *dev web*. **Aterrizó:** el `finally` de `fetchOrdersList` limpia el indicador cuando la llamada es la última ([`MostradorPage.tsx:652-656`](../../../../apps/web/src/pages/MostradorPage.tsx#L652-L656)) y las mutaciones comprueban `selectedOrderIdRef` antes de escribir ([`MostradorPage.tsx:1213,1226,1277`](../../../../apps/web/src/pages/MostradorPage.tsx#L1213)).
2. **Grupo de entrega conjunta huérfano y evento `edited` vacío** — *dev api*. **Aterrizó:** la anulación limpia el grupo del pedido sobreviviente ([`orders-routes.ts:1322`](../../../../apps/api/src/commercial/orders-routes.ts#L1322)) y el `PATCH` sale sin escribir cuando no hay cambios ([`orders-routes.ts:1197`](../../../../apps/api/src/commercial/orders-routes.ts#L1197)).
3. **`VITE_APP_TIMEZONE` en proxy y Compose, `.env.example` y nota de `--force-recreate osrm`** — *infra*. **Aterrizó:** [`proxy.Dockerfile:6,11`](../../../../infra/proxy.Dockerfile#L6), [`docker-compose.yml:103`](../../../../infra/docker-compose.yml#L103), [`.env.example:41`](../../../../.env.example#L41) y [`infra/README.md:87`](../../../../infra/README.md#L87).
4. **Paridad de fallback de Google Maps en `AdminCompanyPage` y cierre del autocompletado con `Escape`** — *dev web*. **Aterrizó:** `CompanyMapErrorBoundary` con `onError` y pin proporcional ([`AdminCompanyPage.tsx:7-21,129-132,351`](../../../../apps/web/src/pages/AdminCompanyPage.tsx#L7-L21)) y cierre con `Escape` ([`MostradorPage.tsx:1633`](../../../../apps/web/src/pages/MostradorPage.tsx#L1633)).
5. **Pruebas reales de filtros y cursor en `GET /orders` y `GET /board-notices`** — *QA*. **Aterrizó:** [`api.integration.test.ts:1133,1143,1295,1304`](../../../../apps/api/test/api.integration.test.ts#L1133).
6. **Modularizar `MostradorPage.tsx` y `orders-routes.ts`** — *dev*. **No aterrizó:** crecieron de 2,525 a 2,755 líneas y de 1,306 a 1,453. La épica repitió el patrón en `trips.ts` y `DispatchPage.tsx`.
7. **Reconciliar `E01-UJ-1` y sincronizar el `EXPERIENCE.md` del sistema UX** — *PO/UX*. **Aterrizó en parte:** `E01-UJ-1` ya lista «Referencias» entre los ocho campos ([`prd-epic-pedido-con-pin-verificado.md:55`](../epic-pedido-con-pin-verificado/prd-epic-pedido-con-pin-verificado/prd-epic-pedido-con-pin-verificado.md#L55)); la sincronización del `EXPERIENCE.md` del sistema UX no se verificó en esta retrospectiva (alcance acotado, no comprobado).
8. **Lección: recompilar `@geokontrol/core` tras cambiar esquemas** — *dev/workflow*. **Sin evidencia encontrada:** no hay regla escrita ni paso de CI que lo garantice más allá del orden del propio flujo.
9. **Lección: división explícita de módulos cuando varias historias tocan el mismo archivo** — *PO/dev*. **No aterrizó:** E02 repitió el patrón a mayor escala (ver god-class).

## Action items

Propuestos al cierre del 2026-12-10, no aplicados entonces. La retropropuesta no ejecuta el ciclo de desarrollo; el estado posterior se anota en cada ítem.

1. **[Reflejado en contrato `v1.2.0` · Owner: arquitecto]** Completar [`contract.yaml`](arch-epic-agrupacion-y-asignacion/contract.yaml) con lo que la API ya responde y el contrato no declaraba: `409 SHIPMENT_CHANGED` en `conclude-cancellation` y en `PATCH /trips/:id/stops`, `shipmentIds` en `TripStop`, el endpoint `GET /dispatch/crew-availability` y el `400 VALIDATION_ERROR` del cursor del listado. Quedó reflejado en contrato `v1.2.0` (2026-12-26, documentado el 2026-12-28).
2. **[Atendido · Owner: UX]** [`EXPERIENCE.md`](ux-epic-agrupacion-y-asignacion/EXPERIENCE.md) alineado con las enmiendas de la 2.5: `Registrar salida` como cuarta acción del drawer y sin `＋ Nuevo viaje` en `Viajes` ni en armado (2026-12-28).
3. **[High · Owner: dev/QA]** Hacer la suite de integración ejecutable por historia: fixtures propias en cada `it` y sacar las filas de `2.3` del `it` de `2.2`.
4. **[Atendido en parte · Owner: workflow/CI]** Los planes 2.1..2.5 ya registran quién ejecutó la verificación y con qué resultado (2026-12-28); sigue abierto que el omitido de la suite de PostgreSQL sea visible en local (aviso explícito en `pnpm test`, en `_bmad-output/backlog/story-suite-integracion-e02-por-historia-y-aviso-local.md`).
5. **[Resuelto por `E05` · Owner: PO]** La decisión del supervisor cuando un viaje sale sin telemetría (`INV-3`) queda registrada con la alerta `arranque_sin_telemetria` y `POST /api/v1/telemetry/alerts/:id/resolve` (`resolved_by`, `resolved_at`, `resolution_note`).
6. **[Atendido · Owner: PO]** Los planes `2.3` y `2.4` ya declaran en `context` los mockups citados por sus tickets (`despacho-supervisor.html`, `despacho-lofi.html`) y `tickets.py trace` queda sin `missing_context` (2026-12-28).
7. **[Defer · Owner: dev]** Ticket de refactor: dividir [`trips.ts`](../../../../apps/api/src/dispatch/trips.ts) por interés (parámetros y catálogos, planificación, guardado, vida del viaje, cancelación) y [`DispatchPage.tsx`](../../../../apps/web/src/pages/DispatchPage.tsx) por panel; extraer el mapa compartido con `AdminCompanyPage` (en `_bmad-output/backlog/story-refactor-despacho-trips-y-dispatchpage.md`).

## Decision records

Los dos registros se aprobaron el 2026-12-10 y se escribieron.

1. **Escrito — [`../../../../docs/decisions/adr-ruta-planeada-sin-recalculo-en-curso.md`](../../../../docs/decisions/adr-ruta-planeada-sin-recalculo-en-curso.md)** — *La ruta planeada no se recalcula con el viaje en curso.* Origen: [plan de `2.5`](./tickets/story-vida-del-viaje-y-cancelacion-plan.md) (Design Notes y decisión del 2026-12-09) y [`epic…md:159`](epic-agrupacion-y-asignacion.md#L159), commits `9b2d1d0` y `db6d80e`. Gobierna `E02-REQ-46`, `INV-10` y `AD-23`. **Estado: aprobado y escrito.**
2. **Escrito — [`../../../../docs/decisions/adr-arranque-por-telemetria-sin-autor.md`](../../../../docs/decisions/adr-arranque-por-telemetria-sin-autor.md)** — *El arranque por telemetría no fabrica bitácora sin persona.* Origen: [plan de `2.5`](./tickets/story-vida-del-viaje-y-cancelacion-plan.md) (Implementation Notes) y [`contract.yaml:424`](arch-epic-agrupacion-y-asignacion/contract.yaml#L424), commits `9b2d1d0` y `0cd0597`. Gobierna `E02-REQ-24` e `INV-3`. **Estado: aprobado y escrito.**

## Acceptance verdict

- **Veredicto:** **`accepted-with-open-items`** (`criteria: declared`).
- **Criterios declarados:** el archivo de épica trae `Requirements` (`E02-REQ-01..54`), siete `Invariants`, tabla de `OKRs` y cinco cláusulas de `Done when`; no hizo falta perfilar criterios.
- **Base de evidencia:** `pending_tickets` vacío y las cinco historias en `done`; `tickets.py trace` limpio (`54/54` requisitos, `0` huérfanos, `OKR-1` mapeado, siete invariantes declarados); suites verdes con la integración contra PostgreSQL 18 ejecutada y repetible (12/12 dos veces); CI verde en los siete envíos de la épica con el servicio de base; y las costuras entre historias revisadas sin divergencia.
- **Chequeo de cierre (contexto fresco, 2026-12-10):** confirmó `54/54` requisitos y cuatro de las cinco cláusulas de `Done when` con fuente en código y pruebas. La quinta —«los catálogos llegan de `epic-catalogos-operativos`»— depende de una épica que aún no se construye; el dueño la cerró con la lectura ya fijada el 2026-12-09: E02 opera sobre las filas sembradas y el alta la administra E09, así que la llegada del catálogo no es criterio de cierre de E02. El mismo chequeo marcó como bloqueo de contrato los desvíos del ítem 1, que quedan en manos del arquitecto y no cambian el código entregado.
- **Por qué no fue `accepted` a secas al cierre:** el 2026-12-10 quedaban abiertos el contrato sin los desvíos que la API ya exponía (ítem 1, reflejado después en contrato `v1.2.0` y arquitectura `v1.3.0`), la experiencia de la épica con la navegación retirada (ítem 2, alineada el 2026-12-28 por el ticket de documentación E02) y la suite de integración atada al orden entre historias (ítem 3). Ninguno bloquea el código entregado; de los abiertos, la suite de integración afecta a quienes construyan encima (`E08` y próximas épicas).

## Open questions

- **Resuelta por `E05` (anotado el 2026-12-28):** la decisión del supervisor sobre un viaje sin telemetría se registra mediante la alerta `arranque_sin_telemetria`, que el supervisor resuelve con `POST /api/v1/telemetry/alerts/:id/resolve` (`resolved_by`, `resolved_at`, `resolution_note`); no se reescribe `INV-3`.
- ¿Se aceptan los dos registros de decisión propuestos, o alguno se considera ya cubierto por `AD-23` y el contrato?
- ¿El refactor de `trips.ts` y `DispatchPage.tsx` entra como ticket propio antes de `E05`, que va a tocar `/despacho` otra vez, o se difiere a después de `E09`?
