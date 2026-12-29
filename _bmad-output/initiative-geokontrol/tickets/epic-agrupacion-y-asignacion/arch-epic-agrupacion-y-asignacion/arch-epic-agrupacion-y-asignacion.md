---
title: "E02: Agrupación y asignación — Diseño Técnico de Épica"
template: arch-epic
label: "Epic Technical Design"
version: 1.3.0
category: delivery
status: final
created: "2026-12-09"
updated: "2026-12-28"
sources:
  - "_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/epic-agrupacion-y-asignacion.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/prd-epic-agrupacion-y-asignacion/prd-epic-agrupacion-y-asignacion.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/ux-epic-agrupacion-y-asignacion/ux-epic-agrupacion-y-asignacion.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/ux-epic-agrupacion-y-asignacion/EXPERIENCE.md"
  - "_bmad-output/initiative-geokontrol/arch-spine-geokontrol/arch-spine-geokontrol.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-pedido-con-pin-verificado/arch-epic-pedido-con-pin-verificado/arch-epic-pedido-con-pin-verificado.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-pedido-con-pin-verificado/arch-epic-pedido-con-pin-verificado/contract.yaml"
  - "_bmad-output/initiative-geokontrol/tickets/epic-catalogos-operativos/epic-catalogos-operativos.md"
  - "apps/api/src (commercial, notices, routing, auth, admin) — código entregado por E01"
  - "apps/web/src (App.tsx, pages, lib/api.ts) — consola de mostrador entregada por E01"
  - "_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/arch-epic-entrega-firmada/arch-epic-entrega-firmada.md (AD-90, extensión aditiva de tripulación y no-op TRIP_CREW_NO_CHANGE)"
  - "_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/arch-epic-entrega-firmada/contract.yaml (v1.3.0)"
  - "_bmad-output/backlog/story-decisiones-de-costura-e03-e05-e02.md (decisión del dueño 2026-12-26 sobre TRIP_CREW_NO_CHANGE)"
  - "docs/decisions/adr-correccion-de-tripulacion-de-viaje-cerrado.md (AD-90 enmendada 2026-12-26)"
  - "infra/migrations, infra/docker-compose.yml, infra/scripts/osrm-build-extract.sh"
---

# E02: Agrupación y asignación — Diseño Técnico de Épica

## Table of Contents

- [Context and inherited spine](#context-and-inherited-spine) — Ticket, PRD, UX, OKR-1 y AD-1..AD-19 heredados
- [Codebase grounding](#codebase-grounding) — Módulos reales que E02 extiende y el hueco que deja E01
- [Story seam contracts](#story-seam-contracts) — Endpoints `/api/v1/dispatch/*`, DTOs y `contract.yaml`
- [Data schema and migrations](#data-schema-and-migrations) — Catálogos, envíos, viajes, paradas y ruta planeada
- [Component and state flows](#component-and-state-flows) — Guardado, reserva con vencimiento, arranque y cancelación
- [Invariants and decisions](#invariants-and-decisions) — Decisiones locales `AD-20` a `AD-28`
- [Stack](#stack) — Sin dependencias nuevas; `/trip` y `/table` habilitados por MLD
- [Spine impact and deferred](#spine-impact-and-deferred) — Índice de contratos, obligación sobre E09 y diferidos
- [Open questions](#open-questions) — Supuestos acotados sin bloqueo

## Context and inherited spine

- **Documentos rectores:** [Ticket de E02](../epic-agrupacion-y-asignacion.md) · [PRD de E02](../prd-epic-agrupacion-y-asignacion/prd-epic-agrupacion-y-asignacion.md) · [UX de E02](../ux-epic-agrupacion-y-asignacion/ux-epic-agrupacion-y-asignacion.md) · [Contrato de experiencia](../ux-epic-agrupacion-y-asignacion/EXPERIENCE.md) · [Espina de arquitectura](../../../arch-spine-geokontrol/arch-spine-geokontrol.md).
- **Capacidad y resultado:** cubre agrupación por punto y asignación de paradas (`CAP-2`) y es **habilitador** de [`OKR-1`](../../../prd-geokontrol/prd-geokontrol.md#okrs). No mide banda propia: deja guardado el plan para que `KR-1.1` (responder por un viaje, `Passable` ≤ 10 min, `Good` ≤ 2 min) y `KR-1.2` (viajes con telemetría completa, `Passable` 70 %, `Good` 90 %) se lean en `E05` y `E08`.
- **Requisitos que gobiernan el diseño:** `E02-REQ-01`..`54` repartidos en las historias `E02-S1`..`E02-S5`. **Estado:** `E02` en `done` con retrospectiva `accepted-with-open-items` (2026-12-10); la extensión aditiva de tripulación de `E03` (done, 2026-12-25) y el rechazo no-op `TRIP_CREW_NO_CHANGE` (decisión del dueño 2026-12-26) quedan reflejados en este documento v1.3.0 y en [contract.yaml](contract.yaml) v1.2.0 (`AD-90`).
- **Invariantes vinculantes:** aviso de arranque (`INV-3`), ruta planeada intacta (`INV-10`), ruteo solo por el backend (`INV-11`), pin capturado una vez (`INV-12`), ETA y alertas en el backend (`INV-13`), aislamiento por empresa (`INV-15`), se corrige la persona y no la unidad (`INV-19`).
- **Decisiones heredadas de la espina (solo lectura):**
  - Una instalación por empresa (`AD-1`): ninguna tabla lleva columna de empresa; la fila única `company_settings` (`CHECK (id = 1)`) es la configuración.
  - La unidad es el sujeto del dato operativo (`AD-2`): el viaje se ancla a la unidad; el operador es atribución, no llave.
  - Un solo motor de datos (`AD-3`) y un despliegue por compose (`AD-7`), con esquema avanzando por migraciones versionadas.
  - El operador no tiene sesión propia (`AD-5`): la identidad de quien ejecuta sale del viaje asignado.
  - La geometría se calcula en el backend, no en la base (`AD-10`): coordenadas guardadas, distancia a polilínea en un módulo compartido, sin PostGIS.
  - API e ingesta en procesos separados (`AD-11`): `api` y `worker` desde la misma imagen, sin estado compartido en memoria.
  - La captura del pin no admite excepciones de cobertura (`AD-12`): tres resultados nombrados, sin tiempo estimado inventado.
  - El extracto de OSRM se corta por instalación y se reconstruye por calendario (`AD-13`).
  - Sesión opaca en PostgreSQL y cuatro roles web (`AD-14`): `supervisor` opera el despacho; `dueño` lee.
- **Decisiones heredadas del diseño de E01 (solo lectura):** semilla TypeScript con Fastify, `pg` y `dbmate` (`AD-15`); tablero de avisos desacoplado de la UI de despacho (`AD-16`); parámetros de enganche vial `radiuses=500;2000` (`AD-17`); validación OSRM vinculada por identificador (`AD-18`); Google Maps solo como ayuda de posicionamiento (`AD-19`).
- **Diferencia con E01 que condiciona todo el modelo:** los puntos de entrega son **del cliente** (`delivery_points.customer_id NOT NULL`), así que dos clientes nunca comparten `delivery_point_id` aunque su pin sea el mismo predio. `E02-REQ-05` (agrupar por punto, no por cliente) y `E02-REQ-08` (una parada con envíos de dos clientes) obligan a agrupar **por coordenada**, no por llave foránea. El diseño lo trata así desde el esquema.

## Codebase grounding

Módulos reales inspeccionados en el repositorio, que E02 extiende sin reemplazar:

| Seam vivo | Estado real | Qué hace E02 |
|---|---|---|
| `apps/api/src/app.ts` | `buildApp()` registra plugins sin `prefix`; cada ruta declara su ruta absoluta `/api/v1/...`. Recibe `pool`, `osrmClient`, `appTimezone` por opciones. | Registra `dispatchRoutes` con el mismo patrón, reutilizando el `osrmClient` ya construido en `buildApp`. |
| `apps/api/src/commercial/orders-routes.ts` | 8 endpoints (de los 20 que expone la API); **todos los de escritura son `roles: ['vendedor']`**; `GET /orders` y `GET /orders/:id` ya admiten `supervisor` y `dueno`. Lee y protege `status` con `SELECT ... FOR UPDATE`. | Consume pedidos `capturado`; escribe la transición a `asignado` y `cancelado`, que hoy no existe en ningún endpoint. |
| `apps/api/src/routing/osrm-client.ts` | Único llamador de OSRM. Solo `/route/v1/driving/` con `overview=full&geometries=geojson&alternatives=false&steps=false&radiuses=500;2000`; devuelve `osrm_outcome`, `eta_seconds`, `distance_meters`, `routeGeometry` efímera, nunca lanza. | Se amplía con `plan()` (multiparada, `/trip` y `/route`) manteniendo el mapeo a tres resultados y el mismo cliente inyectable para pruebas. |
| `apps/api/src/notices/board-notices-routes.ts` | `GET /api/v1/board-notices` para `supervisor` y `dueno`, con cursor. Ningún endpoint marca `resolved`. | Añade el cierre del aviso al concluir la cancelación (`E02-REQ-45`). |
| `packages/core/src/schemas.ts` | Zod + `type X = z.infer`; `ORDER_STATUSES` ya incluye `asignado`; `ORDER_AUDIT_EVENT_TYPES` solo tiene `created`, `edited`, `direct_cancelled`, `cancellation_requested`. | Añade esquemas de despacho y los tipos de evento `assigned` y `assignment_cancelled`. |
| `infra/migrations/` | 6 archivos `YYYYMMDDNNNN_*.sql` reversibles con `dbmate`; `uuidv7()`, `TIMESTAMPTZ`, `NUMERIC(9,6)`, texto + `CHECK ... IN (...)` en vez de enums, `snake_case`, sin columna de empresa. | Añade tres migraciones siguiendo exactamente ese patrón. |
| `apps/api/src/db.ts` | `withTransaction(pool, fn)` y `verifyMigrationsApplied` que aborta el arranque si falta un archivo. | Usa `withTransaction` para guardar viaje, anular y concluir cancelación. |
| `apps/api/src/auth/plugin.ts` | `config.auth`, `config.roles`, `config.allowMustChangePassword`; `request.authUser`. | Usa `roles: ['supervisor']` y `['supervisor','dueno']` para lectura. |
| `apps/web/src/App.tsx` | `/despacho` existe para `supervisor` pero renderiza el placeholder `RoleShell`. | Reemplaza el placeholder por la consola de despacho. |
| `apps/web/src/lib/api.ts` | Envoltorio `requestJson` con `credentials: 'include'` y un método por endpoint. | Añade los métodos de despacho. |
| `apps/web/src/auth/AuthContext.tsx` | `useAuth()` ya expone `distributionCenter` para centrar el mapa. | Lo usa como centro y extremo de la ruta planeada. |
| `apps/api/test/` | Vitest; doble de `Pool` en memoria por coincidencia de SQL (`routes.test.ts`, `orders.test.ts`) y suite real con `describe.skipIf(!TEST_DB_URL)` que aplica migraciones arriba/abajo. | Repite ambos patrones: doble en memoria para rutas y suite real para las restricciones de esquema. |
| `apps/worker/src/index.ts` | Esqueleto: guard de migraciones, latido de 60 s. **Sin cola, sin cron, sin biblioteca de trabajos.** | No añade trabajos: el vencimiento de reservas y el aviso de viaje sin arrancar se evalúan al leer. |

**El hueco concreto.** Ningún endpoint escribe `status = 'asignado'`: solo lo escriben fixture de prueba con SQL directo. `/despacho` no tiene lógica. No existe tabla de viajes, paradas, unidades ni operadores, ni canal de tiempo real (`AD-9` reserva SSE a `E05`).

## Story seam contracts

El contrato legible por máquina con DTOs, códigos de error y parámetros exactos vive en [contract.yaml](contract.yaml). Todos los errores siguen el sobre único `{ code, message, fields? }` que ya aplica `setErrorHandler` en `apps/api/src/app.ts`.

Todo el módulo vive bajo `/api/v1/dispatch`. Escritura: `supervisor`. Lectura de tablero y viajes: `supervisor` y `dueno`.

### Envíos y agrupación (`E02-S1`)

| Operación | Método y ruta | Comportamiento clave |
|---|---|---|
| Listar envíos | `GET /api/v1/dispatch/shipments` | Devuelve los envíos del día operativo (`APP_TIMEZONE`) y, en `overdue`, los pendientes de fechas anteriores (`E02-REQ-01`, `E02-REQ-02`). Agrupa por coordenada persistida, no por cliente (`E02-REQ-05`). Marca `jointDelivery` cuando algún pedido trae `joint_delivery_group_id` (`E02-REQ-06`). En `suggestedPairs` propone los envíos cuyos pines quedan a 30 m o menos, sin unirlos (`E02-REQ-04`). |
| Ruta del envío | `GET /api/v1/dispatch/shipments/:id/route` | Llama OSRM desde el centro al pin y devuelve geometría **efímera**, igual que `validate-pin`; no se persiste, porque no es la ruta planeada del viaje (`E02-REQ-03`, `INV-10`, `INV-11`). |
| Fusionar a 30 m | `POST /api/v1/dispatch/shipments/:id/merge` | Reasigna los pedidos al envío conservado y elimina el sobrante; exige que la distancia entre pines sea ≤ 30 m y registra autor y hora (`E02-REQ-04`, `E02-REQ-07`). «Mantener separados» no se persiste: descarta la sugerencia en la sesión. |
| Catálogos | `GET /api/v1/dispatch/catalogs` | Una sola llamada devuelve unidades, operadores, ayudantes, gasolineras y almacenes activos. Son listas cortas y estables; evita cinco viajes al abrir el armado. |

**Materialización del envío.** `dispatch_shipments` no la escribe `E01`: los pedidos nacen sin envío. `apps/api/src/dispatch/shipments.ts` expone `ensureShipmentsForOrders(tx, orderIds)` y lo llama **al inicio de toda lectura y escritura del despacho**, dentro de la misma transacción:

1. Toma los pedidos con `shipment_id IS NULL` y los agrupa por `(delivery_lat, delivery_lng)`.
2. Inserta el envío con `INSERT ... ON CONFLICT (lat, lng) DO NOTHING` y reasigna los pedidos.
3. La fusión a 30 m y el guardado del viaje corren después, sobre envíos ya existentes.

El índice único `(lat, lng)` hace la operación idempotente y segura entre dos supervisores concurrentes, así que dos lecturas simultáneas no crean envíos duplicados y la reserva nunca se duplica.

**Color por envío:** lo asigna la UI desde una paleta fija de seis colores y **no se persiste ni se liga al cliente** (`E02-REQ-07`). El backend no conoce el color; la parada con dos clientes toma el color de su primer envío en pantalla (`E02-REQ-08`).

### Reserva del armado (`E02-S2`)

| Operación | Método y ruta | Comportamiento clave |
|---|---|---|
| Reservar | `POST /api/v1/dispatch/drafts/:draftId/reservations` | Reserva los envíos a nombre del supervisor con vencimiento deslizante. Si otro los tiene, responde `200` con la lista `conflicts` que nombra al dueño y su hora; no es un error, es un conflicto parcial (`E02-REQ-20`, `E02-REQ-21`). |
| Liberar | `DELETE /api/v1/dispatch/drafts/:draftId/reservations` | Libera el armado completo al salir o descartar. |
| Vencimiento | se evalúa al leer | Una reserva con `expires_at <= now()` se considera liberada; el barrido ocurre en la siguiente escritura del mismo armado (`E02-REQ-52`, `E02-REQ-53`). No hay cron. |

### Cálculo del plan (`E02-S2`)

| Operación | Método y ruta | Comportamiento clave |
|---|---|---|
| Planear | `POST /api/v1/dispatch/drafts/:draftId/plan` | Recibe la secuencia pretendida, su `orderMode` y el `pivotShipmentId` del armado. Devuelve geometría, hora estimada por parada, duración y distancia, **sin guardar** (`E02-REQ-10`..`REQ-13`, `E02-REQ-17`..`REQ-19`). Es la llamada que deshabilita `Guardar viaje` mientras se recalcula. |
| Guardar viaje | `POST /api/v1/dispatch/trips` | Persiste el plan ya calculado, sus paradas, su tripulación y la versión 1 de la ruta planeada, pasa los pedidos a `asignado` y consecuentemente rechaza el guardado si OSRM no respondió (`E02-REQ-22`, `E02-REQ-28`, `E02-REQ-36`, `E02-REQ-41`). |

**El pivote no fija la primera parada.** `pivotShipmentId` es el envío desde el que arrancó el armado. Entra siempre a la secuencia y se guarda en `dispatch_events` para auditoría, pero **nunca** se fuerza a la posición 1: con `orderMode = 'propuesto'` el planificador lo ordena como a cualquier otro, y con `orderMode = 'manual'` manda la secuencia que envió el supervisor (`E02-REQ-09`).

**OSRM se consulta fuera de la transacción de escritura.** `POST /drafts/:draftId/plan` y `POST /trips` calculan el plan **antes** de abrir la transacción; el timeout de 3 000 ms y el bloqueo de filas no se solapan. La transacción de guardado solo revalida reservas, folio y unidad libre, y persiste el plan que ya tiene en la mano. Si el plan falla, el guardado se rechaza sin abrir transacción (`E02-REQ-22`).

El cliente **nunca** calcula orden, ruta ni tiempo estimado: solo muestra el resultado del servidor (`E02-REQ-13`, `INV-11`, `INV-13`). Los pines llegan de `delivery_lat/lng` ya persistidos en `orders`; E02 no vuelve a geocodificar (`E02-REQ-14`, `INV-12`).

### Viajes y tripulación (`E02-S3`, `E02-S5`)

| Operación | Método y ruta | Comportamiento clave |
|---|---|---|
| Listar viajes | `GET /api/v1/dispatch/trips` | Viajes del día operativo con estado, tripulación, paradas y totales. |
| Detalle | `GET /api/v1/dispatch/trips/:id` | Devuelve paradas, orden, ruta planeada vigente, hora estimada por parada y datos de entrega (`E02-REQ-42`). |
| Editar paradas y orden | `PATCH /api/v1/dispatch/trips/:id/stops` | Exige `status = 'asignado'`; recalcula y añade una versión nueva de la ruta planeada (`E02-REQ-23`). |
| Corregir tripulación | `PATCH /api/v1/dispatch/trips/:id/crew` | Acepta `operatorId`, `assistantIds` y `reason?` opcional (1..500, recortado, vacío->null). `unitId` distinto se rechaza siempre con `409 TRIP_UNIT_IMMUTABLE`. Con `asignado` y `en_curso` conserva la regla E02 (incluido `TRIP_OPERATOR_BUSY`); con `cerrado` se acepta solo si `trip_verdicts` no existe o `frozen_at IS NULL`, sin evaluar `TRIP_OPERATOR_BUSY`, y con `cerrado` congelado responde `409 TRIP_VERDICT_FROZEN`; `cancelado` responde `409 TRIP_NOT_EDITABLE_IN_STATUS`. Si tras normalizar (operador en minúsculas; conjunto de ayudantes en minúsculas sin orden ni duplicados; motivo recortado/vacío->null) operador y conjunto de ayudantes no cambian, responde `409 TRIP_CREW_NO_CHANGE` sin insertar `dispatch_events:crew_corrected` ni escribir nada; un motivo distinto con tripulación idéntica es no-op. Precedencia: forma -> 404 -> `TRIP_UNIT_IMMUTABLE` -> estado no editable -> `TRIP_CREW_NO_CHANGE` -> activos/`TRIP_OPERATOR_BUSY` solo con cambio real -> escritura. Registra `dispatch_events:crew_corrected` con valores anteriores y nuevos, `reason` normalizado, autor y hora; `dispatch_events` es append-only desde `202612260004`. No toca evidencia de entrega, veredicto, paradas, pedidos, ruta ni horas: el operador de cada evento se lee de la tripulación vigente (`E02-REQ-26`, `E02-REQ-27`, `INV-19`, `AD-28`, extensión E03 `AD-90`). |
| Registrar salida | `POST /api/v1/dispatch/trips/:id/depart` | Marca `en_curso` con `start_source = 'manual'`, autor y hora (`E02-REQ-24`, `INV-3`). Bloquea paradas y orden (`E02-REQ-25`). |
| Anular | `POST /api/v1/dispatch/trips/:id/cancel` | Solo antes del arranque: pedidos a `capturado`, viaje `cancelado`, unidad y operador liberados (`E02-REQ-29`, `E02-REQ-30`). |
| Concluir cancelación | `POST /api/v1/dispatch/trips/:id/conclude-cancellation` | Retira el pedido, elimina la parada vacía, pasa el pedido a `cancelado` y resuelve el aviso del tablero (`E02-REQ-44`, `E02-REQ-45`). Acepta `asignado` **y `en_curso`**: es la única escritura de paradas permitida tras el arranque, porque dejar el pedido en `cancelacion_solicitada` para siempre rompería el flujo. **Con `asignado` recalcula desde el centro e inserta una versión nueva de ruta; con `en_curso` no recalcula**: retira y elimina la parada, pero el plan no se reescribe, porque una ruta recalculada desde el centro a mitad de viaje sería falsa y reordenaría paradas ya visitadas (`E02-REQ-46` se cumple completo solo antes del arranque, conforme a la regla del PRD «el plan no se reescribe: `E05` ajusta con el movimiento real»). |
| Tablero del despacho | `GET /api/v1/dispatch/board` | Devuelve los avisos pendientes de `order_board_notices` más los viajes `asignado` que excedieron 20 minutos su hora de salida sin arrancar, **derivados al leer** (`E02-REQ-43`, `E02-REQ-54`). |

### Paradas especiales (`E02-S4`)

| Regla | Comportamiento por contrato |
|---|---|
| Alta al inicio | Una parada `gasolinera`, o un `almacen` cuando es la única del viaje, entra a la secuencia **inmediatamente después de la salida del centro** y es reubicable como cualquier otra (`E02-REQ-32`, `E02-REQ-49`). El alta es una posición más en `stops`; el backend no la reubica por su cuenta. |
| Varios almacenes | Dos o más paradas `almacen` se ordenan con el criterio de `AD-22` y el supervisor puede reordenarlas (`E02-REQ-50`). |
| Viaje especial solo de carga | Un viaje es válido con **cero paradas `entrega`** si tiene al menos una `gasolinera`. `TRIP_EMPTY` solo aplica a un viaje sin ninguna parada (`E02-REQ-33`). |
| Sin almacenes configurados | `POST /drafts/:draftId/plan` y `POST /trips` rechazan una parada `almacen` sin `warehouseId` con `409 WAREHOUSE_NOT_CONFIGURED`. El backend **nunca** acepta coordenadas escritas a mano para una parada de almacén; la UI deshabilita `＋ Almacén` (`E02-REQ-47`, `E02-REQ-48`). |
| Almacén único | Con un solo almacén activo el cliente lo envía directo; el backend no adivina cuál es y exige siempre `warehouseId` explícito (`E02-REQ-47`). |

### Costura aditiva con `E03` para la corrección de tripulación de viaje cerrado

`E03` (done, 2026-12-25) extiende de forma aditiva `PATCH /api/v1/dispatch/trips/:id/crew` para corregir la tripulación de un viaje `cerrado` mientras el veredicto de `E05` no esté congelado (`trip_verdicts` ausente o `frozen_at IS NULL`). El contrato vigente de `E02` es `v1.2.0` (2026-12-26, con `TRIP_CREW_NO_CHANGE`) y este documento `v1.3.0`; la extensión no cambia `TripDetail`, `TripCrew`, `TripStop` ni `TripSummary`:

- `asignado` y `en_curso` conservan la regla E02 sin cambios (ayudantes activos, tope de cinco y `409 TRIP_OPERATOR_BUSY` cuando el operador ya va en otro viaje abierto).
- `cerrado` se acepta solo si el veredicto no está congelado; en `cerrado` no se evalúa `TRIP_OPERATOR_BUSY`. Con `frozen_at` no nulo responde `409 TRIP_VERDICT_FROZEN`; `cancelado` responde `409 TRIP_NOT_EDITABLE_IN_STATUS`.
- `unitId` distinto responde `409 TRIP_UNIT_IMMUTABLE` en cualquier estado (`AD-28`, `INV-19`).
- El request suma `reason?` (1..500, opcional, recortado) y el evento `dispatch_events:crew_corrected` guarda `previous`, `next`, `reason`, `author_id` y `created_at`. La migración `202612260004_crew_correction_audit.sql` de `E03` vuelve `dispatch_events` append-only con triggers que rechazan `UPDATE`, `DELETE` y `TRUNCATE`.
- No se modifica `trip_verdicts`, `delivery_events`, paradas, pedidos, ruta ni horas. La evidencia de entrega queda intacta y el operador de cada evento se resuelve de la tripulación vigente (`AD-90`, `E03-REQ-94`..`104`).

**Enmienda 2026-12-26 (`TRIP_CREW_NO_CHANGE`, contrato v1.2.0):** una corrección sin cambio real se rechaza de forma explícita y no genera evento. La comparación normaliza `operatorId` como UUID en minúsculas, `assistantIds` como conjunto de UUID en minúsculas (sin orden ni duplicados) y `reason` recortado con vacío→nulo; hay cambio real solo si cambia el operador o el conjunto de ayudantes. Un motivo distinto con tripulación idéntica es no-op y no se guarda, porque el motivo solo se registra con cambio real. Precedencia: validación de forma (`400 VALIDATION_ERROR`) → `404 TRIP_NOT_FOUND` → `409 TRIP_UNIT_IMMUTABLE` → estado no editable (`TRIP_NOT_EDITABLE_IN_STATUS`/`TRIP_VERDICT_FROZEN`) → `409 TRIP_CREW_NO_CHANGE` → validación de operador/ayudantes activos y `TRIP_OPERATOR_BUSY` solo con cambio real → escritura. El no-op no valida activos ni ocupación porque no escribe. Conserva `INV-19`, unidad inmutable, cerrado no congelado y sin `TRIP_OPERATOR_BUSY` en cerrado; no requiere migración (`reason` viaja en payload JSONB).

### Costura con `E05` para el arranque por telemetría

`E02-REQ-24` admite dos disparadores. El manual lo cubre `POST /dispatch/trips/:id/depart`. El de telemetría lo produce `E05` desde `apps/worker`, en otro proceso, así que se fija un contrato interno:

`POST /api/v1/internal/dispatch/trips/start-by-unit` — cabecera `X-Internal-Token` con `INTERNAL_API_TOKEN`, cuerpo `{ unitId, occurredAt }`. Es idempotente: si el viaje de esa unidad ya está `en_curso`, responde `200` con el viaje y no escribe nada. E02 lo implementa ahora y lo deja documentado para E05; sin él, la salida solo puede registrarse a mano.

`E05` ya implementó la parte de `INV-3` que `E02` dejó pendiente: cuando el viaje arranca sin punto válido en los treinta minutos previos abre la alerta `arranque_sin_telemetria`, y el supervisor la resuelve con `POST /api/v1/telemetry/alerts/:id/resolve` (`atendido` → `resuelta`, `falso_positivo` → `descartada`), guardando `resolved_by`, `resolved_at` y `resolution_note`. Así la decisión del supervisor queda registrada con autor y hora; la resolución automática con un punto válido posterior deja autor nulo y lo indica en la nota.

### Códigos de error nuevos

`SHIPMENT_RESERVED`, `SHIPMENT_NOT_FOUND`, `SHIPMENT_CHANGED`, `SHIPMENT_MERGE_TOO_FAR`, `SHIPMENT_MERGE_DIFFERENT_TRIP`, `TRIP_NOT_FOUND`, `TRIP_UNIT_IMMUTABLE`, `TRIP_UNIT_BUSY`, `TRIP_OPERATOR_BUSY`, `TRIP_NOT_EDITABLE_IN_STATUS`, `TRIP_VERDICT_FROZEN`, `TRIP_CREW_NO_CHANGE`, `TRIP_NOT_STARTABLE`, `TRIP_NOT_CANCELLABLE`, `TRIP_EMPTY`, `TRIP_CREW_INCOMPLETE`, `TRIP_TOO_MANY_ASSISTANTS`, `STOP_TYPE_INVALID_FOR_TRIP`, `STOP_SEQUENCE_CONFLICT`, `WAREHOUSE_NOT_CONFIGURED`, `ORDER_NOT_IN_TRIP`, `ROUTE_UNAVAILABLE`, `DRAFT_EXPIRED`. `TRIP_VERDICT_FROZEN` lo comparte con `E03` y aplica a la corrección de tripulación de un viaje `cerrado` con veredicto congelado; `TRIP_CREW_NO_CHANGE` lo comparte con `E03` y rechaza sin evento una corrección sin cambio real.

Los errores de ocupación no agregan campos al sobre: usan el `fields` que ya existe (`Record<string, string[]>`) para devolver `unitCode` y `conflictTripNumber`, o `operatorName`, de modo que la UI componga «La unidad 07 ya tiene un viaje sin cerrar» o «Luis Ramírez ya va en el viaje V-08» sin parsear el mensaje.

## Data schema and migrations

PostgreSQL 18 (`uuidv7()` nativo), `TIMESTAMPTZ` en UTC y `NUMERIC(9,6)` para coordenadas, según las convenciones de la espina. Ninguna tabla lleva columna de empresa (`AD-1`).

```mermaid
erDiagram
  COMPANY_SETTINGS ||--o{ TRIPS : "no, es fila única de configuración"
  UNITS ||--o{ TRIPS : "opera"
  OPERATORS ||--o{ TRIPS : "conduce"
  TRIPS ||--o{ TRIP_ASSISTANTS : "lleva"
  ASSISTANTS ||--o{ TRIP_ASSISTANTS : "va en"
  TRIPS ||--o{ TRIP_STOPS : "recorre en orden"
  TRIP_STOPS ||--o{ TRIP_STOP_ORDERS : "agrupa"
  ORDERS ||--o{ TRIP_STOP_ORDERS : "se entrega en"
  TRIPS ||--o{ TRIP_PLANNED_ROUTES : "planea versiones"
  DELIVERY_POINTS ||--o{ DISPATCH_SHIPMENTS : "origina"
  DISPATCH_SHIPMENTS ||--o{ ORDERS : "agrupa"
  DISPATCH_SHIPMENTS ||--o{ DISPATCH_RESERVATIONS : "se reserva"
  FUEL_STATIONS ||--o{ TRIP_STOPS : "carga en"
  WAREHOUSES ||--o{ TRIP_STOPS : "carga en"
  TRIPS ||--o{ DISPATCH_EVENTS : "audita"
```

### Catálogos operativos y parámetros del despacho

E02 crea estas tablas porque las necesita para construir `E02-S3` y `E02-S4`; `E09` las administra encima sin cambiar las columnas que E02 lee (`AD-25`). Todas llevan `is_active BOOLEAN NOT NULL DEFAULT true` y `created_by`/`created_at`/`updated_by`/`updated_at`, y se dan de baja lógicamente para no romper viajes históricos.

| Tabla | Columnas | Reglas |
|---|---|---|
| `units` | `id UUID PK`, `code TEXT NOT NULL`, `plate TEXT`, `is_active`, auditoría | `UNIQUE (code)`; el `code` es lo que la UI muestra como «unidad 07» y lo que E05 resolverá desde el IMEI. |
| `operators` | `id UUID PK`, `full_name TEXT NOT NULL`, `phone TEXT`, `is_active`, auditoría | Sin cuenta de sistema (`AD-5`). |
| `assistants` | `id UUID PK`, `full_name TEXT NOT NULL`, `is_active`, auditoría | Solo nombre (`E02-REQ-37`). |
| `fuel_stations` | `id UUID PK`, `name TEXT NOT NULL`, `lat NUMERIC(9,6) NOT NULL`, `lng NUMERIC(9,6) NOT NULL`, `is_active`, auditoría | Pin propio del catálogo (`E02-REQ-31`). |
| `warehouses` | `id UUID PK`, `name TEXT NOT NULL`, `lat NUMERIC(9,6) NOT NULL`, `lng NUMERIC(9,6) NOT NULL`, `loading_minutes INTEGER NOT NULL DEFAULT 30`, `is_active`, auditoría | `CHECK (loading_minutes BETWEEN 1 AND 480)` (`E02-REQ-51`). |

`company_settings` recibe dos columnas aditivas, con el mismo patrón de auditoría por bloque que ya usa `dist_center_updated_by/_at` (`E02-REQ-18`, `E02-REQ-52`):

- `stop_service_minutes INTEGER NOT NULL DEFAULT 15 CHECK (stop_service_minutes BETWEEN 1 AND 240)`
- `dispatch_reservation_minutes INTEGER NOT NULL DEFAULT 20 CHECK (dispatch_reservation_minutes BETWEEN 1 AND 240)`
- `dispatch_settings_updated_by UUID REFERENCES users(id)`, `dispatch_settings_updated_at TIMESTAMPTZ`

### Envíos, reservas y auditoría

| Tabla | Columnas | Reglas |
|---|---|---|
| `dispatch_shipments` | `id UUID PK`, `delivery_point_id UUID REFERENCES delivery_points(id)`, `lat NUMERIC(9,6) NOT NULL`, `lng NUMERIC(9,6) NOT NULL`, `created_by UUID REFERENCES users(id)`, `created_at` | **`UNIQUE (lat, lng)`**: la coordenada es la identidad del envío y el índice hace idempotente su materialización. `delivery_point_id` es **nullable y no único**: al fusionar dos clientes en un pin, el envío conserva el punto del primero y el segundo queda sin punto de referencia. La identidad operativa del envío son sus coordenadas, no la llave del cliente. |
| `orders` (alterada) | `+ shipment_id UUID REFERENCES dispatch_shipments(id)` | Índice `(shipment_id)`. Nulo solo para pedidos que nunca entraron al despacho (`cancelado` desde mostrador). |
| `dispatch_reservations` | `id UUID PK`, `shipment_id UUID NOT NULL REFERENCES dispatch_shipments(id) ON DELETE CASCADE`, `draft_id UUID NOT NULL`, `supervisor_id UUID NOT NULL REFERENCES users(id)`, `expires_at TIMESTAMPTZ NOT NULL`, `last_action_at TIMESTAMPTZ NOT NULL`, `released_at TIMESTAMPTZ`, `created_at` | **Índice parcial único `(shipment_id) WHERE released_at IS NULL`**: un envío solo puede estar reservado una vez. Es la garantía que dos constructores implementarían distinto. Índice `(draft_id) WHERE released_at IS NULL`. No lleva `trip_id`: el armado se identifica por `draft_id` y, si el usuario lo descarta, la fila se libera sin depender de un viaje que quizá nunca exista. |
| `dispatch_events` | `id UUID PK`, `entity_type TEXT NOT NULL CHECK IN ('trip','shipment')`, `entity_id UUID NOT NULL`, `event_type TEXT NOT NULL`, `payload JSONB NOT NULL`, `author_id UUID NOT NULL REFERENCES users(id)`, `created_at` | Append-only, mismo patrón que `order_audit_events`; la migración `202612260004_crew_correction_audit.sql` de `E03` agrega triggers que rechazan `UPDATE`, `DELETE` y `TRUNCATE` (`E03-REQ-102`). Registra todos los actos manuales del despacho con autor y hora. `crew_corrected` guarda `previous`, `next` y `reason` en `payload`. Índice `(entity_type, entity_id, created_at ASC)`. |

### Viajes

| Tabla | Columnas | Reglas |
|---|---|---|
| `trips` | `id UUID PK`, `operational_date DATE NOT NULL`, `trip_number INTEGER NOT NULL`, `unit_id UUID NOT NULL REFERENCES units(id)`, `operator_id UUID NOT NULL REFERENCES operators(id)`, `status TEXT NOT NULL CHECK IN ('asignado','en_curso','cerrado','cancelado')`, `planned_departure_at TIMESTAMPTZ NOT NULL`, `planned_return_at TIMESTAMPTZ`, `started_at TIMESTAMPTZ`, `started_by UUID REFERENCES users(id)`, `start_source TEXT CHECK IN ('manual','telemetria')`, `closed_at TIMESTAMPTZ`, `cancelled_at TIMESTAMPTZ`, `cancelled_by UUID REFERENCES users(id)`, `cancel_reason TEXT`, `created_by UUID NOT NULL REFERENCES users(id)`, `created_at`, `updated_by`, `updated_at` | `UNIQUE (operational_date, trip_number)`. **Índice parcial único `(unit_id) WHERE status IN ('asignado','en_curso')`**: una unidad no puede tener dos viajes abiertos (`E02-REQ-38`). `CHECK (start_source IS NULL OR started_at IS NOT NULL)`. |
| `trip_assistants` | `trip_id UUID NOT NULL REFERENCES trips(id) ON DELETE CASCADE`, `assistant_id UUID NOT NULL REFERENCES assistants(id)`, `position SMALLINT NOT NULL` | `PRIMARY KEY (trip_id, assistant_id)` y `UNIQUE (trip_id, position)` con `CHECK (position BETWEEN 1 AND 5)`: el tope de cinco ayudantes queda garantizado por el esquema, no por código (`E02-REQ-37`). |
| `trip_stops` | `id UUID PK`, `trip_id UUID NOT NULL REFERENCES trips(id) ON DELETE CASCADE`, `sequence INTEGER NOT NULL CHECK (sequence >= 1)`, `stop_type TEXT NOT NULL CHECK IN ('entrega','gasolinera','comida','almacen')`, `delivery_point_id UUID REFERENCES delivery_points(id)`, `fuel_station_id UUID REFERENCES fuel_stations(id)`, `warehouse_id UUID REFERENCES warehouses(id)`, `label TEXT`, `lat NUMERIC(9,6)`, `lng NUMERIC(9,6)`, `service_minutes INTEGER NOT NULL DEFAULT 0`, `eta_at TIMESTAMPTZ`, `created_at` | `UNIQUE (trip_id, sequence) DEFERRABLE INITIALLY DEFERRED` para poder reordenar dentro de una transacción. `CHECK (stop_type = 'comida' OR (lat IS NOT NULL AND lng IS NOT NULL))`: la comida **no es punto de ruteo** y no tiene pin. Coherencia de referencia: `CHECK` por tipo, de modo que solo `entrega` trae `delivery_point_id`, solo `gasolinera` trae `fuel_station_id` y solo `almacen` trae `warehouse_id`. Coordenadas y `service_minutes` son **copia del origen al momento de armar**, no referencia viva: si mañana se edita el almacén, el plan auditado no cambia. |
| `trip_stop_orders` | `trip_stop_id UUID NOT NULL REFERENCES trip_stops(id) ON DELETE CASCADE`, `order_id UUID NOT NULL REFERENCES orders(id)` | `PRIMARY KEY (trip_stop_id, order_id)`. Sin único global sobre `order_id`, porque un pedido cancelado y vuelto a capturar debe poder entrar a otro viaje; la exclusividad se garantiza porque solo un viaje `asignado` o `en_curso` puede tenerlo, y eso lo controla la transición de `orders.status` bajo `FOR UPDATE`. |

`trips` no guarda el centro de distribución: sale de `company_settings.dist_center_lat/lng`. La salida y el regreso al centro son posiciones fijas de la secuencia, no filas de `trip_stops` (`E02-REQ-12`).

**Asignación del folio.** `trip_number` es un consecutivo por fecha operativa y se calcula dentro de la transacción de guardado: `pg_advisory_xact_lock(hashtext(operational_date::text))`, luego `coalesce(max(trip_number), 0) + 1` para esa fecha. El bloqueo de aviso de transacción serializa a dos supervisores que guardan a la vez sin tabla de contadores y sin reintentos a ciegas; `UNIQUE (operational_date, trip_number)` queda como red de seguridad. La UI muestra `V-` seguido del número con dos dígitos.

### Ruta planeada (append-only, versionada)

| Tabla | Columnas | Reglas |
|---|---|---|
| `trip_planned_routes` | `id UUID PK`, `trip_id UUID NOT NULL REFERENCES trips(id) ON DELETE CASCADE`, `version INTEGER NOT NULL`, `is_current BOOLEAN NOT NULL DEFAULT true`, `order_mode TEXT NOT NULL CHECK IN ('propuesto','manual')`, `osrm_service TEXT NOT NULL CHECK IN ('trip','route')`, `geometry JSONB NOT NULL`, `legs JSONB NOT NULL`, `total_duration_seconds INTEGER NOT NULL`, `total_distance_meters INTEGER NOT NULL`, `service_seconds INTEGER NOT NULL`, `computed_by UUID REFERENCES users(id)`, `computed_at TIMESTAMPTZ NOT NULL` | `UNIQUE (trip_id, version)` e **índice parcial único `(trip_id) WHERE is_current`**: exactamente una versión vigente y todo el historial conservado. `geometry` es el arreglo `[{lat,lng}]` que sirve de corredor de referencia a `E05` y `E08` (`E02-REQ-16`, `INV-10`); `legs` guarda duración y distancia por tramo alineadas a `trip_stops.sequence`. |

Ningún cambio posterior de estado borra ni reescribe una versión: cada recálculo inserta una nueva y desmarca la anterior. Esa es la razón de existir de la tabla y lo que permite que `E08` compare el plan contra la trayectoria real sin que el plan se haya movido (`INV-10`).

### Secuencia de migraciones `dbmate` (`infra/migrations/`)

1. `202612090001_dispatch_catalogs.sql`: crea `units`, `operators`, `assistants`, `fuel_stations`, `warehouses` y agrega las tres columnas de despacho a `company_settings`.
2. `202612090002_dispatch_shipments.sql`: crea `dispatch_shipments` y `dispatch_reservations`, agrega `orders.shipment_id`, y crea `dispatch_events`.
3. `202612090003_dispatch_trips.sql`: crea `trips`, `trip_assistants`, `trip_stops`, `trip_stop_orders` y `trip_planned_routes` con sus índices parciales.
4. `202612260004_crew_correction_audit.sql` (de `E03`, no de `E02`): vuelve `dispatch_events` append-only con los triggers `dispatch_events_immutable` y `dispatch_events_no_truncate`, y soporta `reason` dentro del `payload` JSONB de `crew_corrected` sin cambiar columnas de despacho. Su `down` elimina triggers y función. `E02` solo inserta eventos nuevos; nunca actualiza ni borra la bitácora.

Cada archivo lleva `-- migrate:up` y `-- migrate:down` reversibles. El `down` de la 002 restaura `orders` quitando `shipment_id`; el de la 003 cae antes que él por el orden inverso de `dbmate`. Las pruebas deben añadir los nombres de las migraciones de E02 a `MIGRATION_FILES` en `apps/api/test/api.integration.test.ts` y actualizar las aserciones estáticas de `apps/api/test/infra.test.ts`.

## Component and state flows

### Guardar un viaje (`E02-S2`, `E02-S3`)

```mermaid
sequenceDiagram
  actor S as Supervisor (apps/web)
  participant API as apps/api • dispatch
  participant OSRM as OSRM MLD (red interna)
  participant DB as PostgreSQL 18

  S->>API: POST /drafts/:draftId/plan { orden, orderMode, salida }
  API->>DB: Lee company_settings, pines y catálogos
  alt orderMode = propuesto
    API->>OSRM: GET /trip/v1/driving/cd;…;…?roundtrip=true&source=first&destination=first
  else orderMode = manual
    API->>OSRM: GET /route/v1/driving/cd;p1;…;pN;cd?overview=full&geometries=geojson
  end
  alt Ruta disponible
    OSRM-->>API: duration, distance, geometría por tramo
    API-->>S: 200 plan efímero (sin guardar) + horas por parada
    S->>API: POST /trips { draftId, tripulación, paradas, salida }
    API->>OSRM: Repite /trip o /route con la secuencia confirmada
    OSRM-->>API: Plan confirmado
    API->>DB: BEGIN · advisory lock del folio · revalida reservas, folio y unidad libre
    API->>DB: INSERT trips, trip_stops, trip_assistants, trip_planned_routes v1
    API->>DB: UPDATE orders SET status='asignado' FOR UPDATE
    API->>DB: Libera reservas del draftId y escribe dispatch_events
    API-->>S: 201 viaje asignado
  else Fuera de cobertura (NoRoute / NoSegment)
    OSRM-->>API: NoRoute / NoSegment
    API-->>S: 409 ROUTE_UNAVAILABLE (fuera de cobertura), sin guardar
  else Ruteo no disponible (timeout / 5xx)
    OSRM-->>API: timeout o 5xx
    API->>DB: INSERT operational_incidents (osrm_unavailable)
    API-->>S: 409 ROUTE_UNAVAILABLE, sin estimación manual
  end
```

Regla de composición del plan, en un solo lugar (`AD-27`): `total_duration_seconds = Σ duración de tramos OSRM + Σ service_minutes de las paradas`, y `eta_at` de cada parada acumula desde `planned_departure_at`. La comida suma 60 minutos donde el supervisor la coloque (`E02-REQ-34`, `E02-REQ-35`); la entrega suma `company_settings.stop_service_minutes` (`E02-REQ-18`); el almacén suma `warehouses.loading_minutes` (`E02-REQ-51`); la gasolinera suma 0.

### Ciclo de vida del viaje

```mermaid
stateDiagram-v2
  [*] --> asignado : POST /dispatch/trips
  asignado --> asignado : PATCH /stops · PATCH /crew · nueva versión de ruta
  asignado --> en_curso : POST /depart (manual) o internal start-by-unit (telemetría)
  asignado --> cancelado : POST /cancel · pedidos a capturado · unidad y operador libres
  cancelado --> [*]
  en_curso --> en_curso : PATCH /crew (la unidad no cambia)
  en_curso --> cerrado : cierre de E05
  cerrado --> cerrado : PATCH /crew (solo si el veredicto E05 no está congelado)
  cerrado --> [*]
```

- `cerrado` **no lo escribe E02**: el cierre es de `E05`. E02 lo lee para rechazar edición de paradas (`E02-REQ-25`, `E02-REQ-30`); la extensión aditiva de `E03` permite corregir la tripulación en `cerrado` mientras `trip_verdicts.frozen_at IS NULL` (`AD-90`). Con el veredicto congelado responde `409 TRIP_VERDICT_FROZEN`; `cancelado` responde `409 TRIP_NOT_EDITABLE_IN_STATUS`.
- Con `status IN ('asignado','en_curso')` la unidad queda tomada por el índice parcial único, así que el siguiente viaje solo es posible después del cierre o de la anulación (`E02-REQ-39`). Ese es el mecanismo, no una validación de aplicación.

### El reloj del viaje se ancla en la salida del centro

`planned_departure_at` es la hora **planeada de salida del centro de distribución**. La fija el supervisor en el armado, con la hora actual como valor inicial y editable mientras el viaje no haya arrancado; cambiarla recalcula el plan y produce una versión nueva de la ruta, como cualquier otra edición de paradas. `started_at` es la salida **real**, la escriba el supervisor a mano o la telemetría.

Toda duración del viaje se cuenta entre esos dos extremos y nunca antes:

| Medida | Cálculo | Qué excluye |
|---|---|---|
| Duración planeada | `planned_return_at = planned_departure_at + total_duration_seconds` | La carga en el centro |
| Duración real | `closed_at - started_at` | El tiempo entre el guardado y la salida |
| Aviso de no arranque (`E02-REQ-54`) | `now() > planned_departure_at + 20 min` con `status = 'asignado'` | — |

El intervalo entre el guardado y la salida es carga en el centro, no viaje. `E08` compara plan contra real entre `started_at` y `closed_at` y nunca contra `created_at`; `E05` ajusta con el movimiento real a partir de la salida. Sin esta regla, una unidad que carga cuarenta minutos después de que el supervisor guardó el viaje aparecería retrasada antes de moverse, y el aviso de `E02-REQ-54` se dispararía durante la carga.

### Reserva con vencimiento y liberación (`E02-REQ-20`, `REQ-21`, `REQ-52`, `REQ-53`)

```mermaid
stateDiagram-v2
  [*] --> activa : POST /drafts/:draftId/reservations
  activa --> activa : acción real del armado (expires_at = now + plazo)
  activa --> liberada : DELETE /drafts/:draftId/reservations
  activa --> vencida : expires_at <= now() evaluado al leer
  vencida --> activa : Retomar viaje (re-reserva lo libre)
  vencida --> [*] : Descartar
  liberada --> [*]
```

- El plazo viene de `company_settings.dispatch_reservation_minutes` (20 por defecto) y se reinicia con cada acción real: alta de envío, reorden, alta de parada especial, cálculo de plan (`E02-REQ-52`).
- Al vencer **no se pierde nada**: el armado vive en el cliente y `Retomar viaje` solo vuelve a reservar lo que siga libre; lo que otro supervisor tomó queda fuera y marcado (`E02-REQ-53`).
- La expiración se resuelve **sin cron**: toda lectura compara `expires_at` con `now()` y toda escritura del armado barre las filas vencidas antes de insertar. Es la razón por la que E02 no añade un planificador al `worker`.

### Cancelación solicitada desde mostrador (`E02-REQ-43`..`REQ-46`)

1. `E01` escribe la fila `cancellation_requested` (`pending`) en `order_board_notices` y deja el pedido en `cancelacion_solicitada`.
2. El tablero de E02 la ve por sondeo; la franja avisa sin recargar.
3. `POST /dispatch/trips/:id/conclude-cancellation` con `{ orderId }` retira el pedido de su parada, elimina la parada si queda sin pedidos, pasa el pedido a `cancelado` y marca el aviso `resolved`. Todo en una transacción, con autor y hora. Con el viaje `asignado` recalcula el plan e inserta una versión nueva de `trip_planned_routes`; con el viaje `en_curso` **no recalcula** y el plan vigente queda como registro de lo que se había planeado.

El `dueño` puede leer el tablero, los viajes y el detalle; toda ruta de escritura bajo `/dispatch` exige `supervisor`.

## Invariants and decisions

### AD-20 — El envío es una entidad persistida que agrupa por coordenada, no por cliente

- **Binds:** E02-S1, E02-S2, E02-S5
- **Prevents:** que la agrupación se derive de `delivery_point_id` y nunca una dos clientes en el mismo predio; que la fusión a 30 m se olvide al recargar; y que dos supervisores reserven el mismo pedido por ventanas distintas.
- **Rule:** `dispatch_shipments` guarda la identidad operativa del envío en `lat`/`lng`, con índice único `(lat, lng)`. `delivery_point_id` es una referencia nullable y no única. `ensureShipmentsForOrders(tx, orderIds)` materializa el envío de forma idempotente al inicio de toda lectura y escritura del despacho. La fusión a 30 m reasigna los pedidos al envío conservado, registra autor y hora y elimina el sobrante. La reserva se ancla al envío, nunca al pedido.
- **Why:** `delivery_points` es del cliente (`customer_id NOT NULL`), así que la llave foránea no puede expresar «mismo predio, distinto cliente»; la coordenada sí.
- Cumple `E02-REQ-04`, `E02-REQ-05`, `E02-REQ-08` y `INV-15` (todo dentro de un despliegue).

### AD-21 — La jornada de la unidad se garantiza con un índice parcial único

- **Binds:** E02-S3, E02-S5
- **Prevents:** dos viajes abiertos para la misma unidad por una condición de carrera entre dos supervisores, y la validación en aplicación que se olvida en el segundo endpoint que crea viajes.
- **Rule:** `CREATE UNIQUE INDEX ... ON trips (unit_id) WHERE status IN ('asignado','en_curso')`. Cualquier inserción o reactivación que viole el índice responde `409 TRIP_UNIT_BUSY` con el folio del viaje abierto. No se implementa la regla con un `SELECT` previo.
- **Why:** `E02-REQ-38` es una restricción de negocio que sobrevive a cualquier camino de escritura; el índice es el único lugar donde no se puede olvidar.
- Cumple `E02-REQ-38` y `E02-REQ-39`; la ocupación del operador **no** se restringe así, porque `E02-REQ-40` exige avisar y pedir confirmación, no impedir.

### AD-22 — El orden propuesto lo resuelve OSRM `/trip`; el orden manual nunca se re-optimiza

- **Binds:** E02-S2, E02-S4, E02-S5
- **Prevents:** un algoritmo propio de optimización que discrepe del ruteo real, y que un recálculo silencioso reordene un plan que el supervisor ya fijó.
- **Rule:** con `orderMode = 'propuesto'`, `apps/api` pide `GET /trip/v1/driving/…?roundtrip=true&source=first&destination=first&overview=full&geometries=geojson` y recupera el orden con `waypoints[i].waypoint_index`. Con `orderMode = 'manual'`, pide `GET /route/v1/driving/…` con la secuencia exacta que envió el supervisor y **no reordena**. Ambas llamadas pasan `radiuses` con los mismos valores de `AD-17` y mapean a los tres resultados de `AD-12`. `order_mode` se guarda en `trip_planned_routes`.
- **Why:** el extracto ya se compila con `osrm-partition`/`osrm-customize` y `osrm-routed --algorithm mld`, así que `/trip` está disponible sin cambiar la infraestructura; y un plan auditado no puede cambiar de orden sin que alguien lo vea.
- Cumple `E02-REQ-10`, `E02-REQ-11`, `E02-REQ-13`, `E02-REQ-50` e `INV-11`.

### AD-23 — La ruta planeada es append-only y versionada; el corredor no se sobrescribe

- **Binds:** E02-S2, E02-S5, E05, E08
- **Prevents:** que una edición del viaje destruya el plan que después hay que comparar, y que el corredor de referencia se mueva bajo los pies de la evaluación de desvíos.
- **Rule:** cada cálculo exitoso inserta una fila nueva en `trip_planned_routes` y desmarca la anterior; el índice parcial único `(trip_id) WHERE is_current` mantiene exactamente una vigente. Nadie hace `UPDATE` ni `DELETE` sobre `geometry` ni sobre `legs`. La geometría se guarda como `[{lat,lng}]` en JSONB, según `AD-10`.
- **Why:** `INV-10` y `E02-REQ-16` no piden «la última ruta», piden que el plan sea auditable frente a la trayectoria real; eso solo se sostiene con historial.
- Cumple `E02-REQ-15`, `E02-REQ-16` e `INV-10`.

### AD-24 — La reserva del armado es un arriendo en base con vencimiento, no un estado en memoria

- **Binds:** E02-S2, E02-S5
- **Prevents:** reservas que mueren con el reinicio del `api`, que dos supervisores se pisen por no haber canal compartido, y un cron nuevo para algo que se resuelve al leer.
- **Rule:** `dispatch_reservations` con índice parcial único `(shipment_id) WHERE released_at IS NULL`; `expires_at = last_action_at + company_settings.dispatch_reservation_minutes`. La expiración se evalúa comparando con `now()` en cada lectura y se barre en cada escritura del armado. El armado del cliente se identifica con `draft_id` UUIDv7 generado en el navegador.
- **Why:** `AD-11` prohíbe estado compartido en memoria y el `worker` no tiene planificador; el arriendo en base cumple `E02-REQ-52` sin añadir una pieza operativa.
- Cumple `E02-REQ-20`, `E02-REQ-21`, `E02-REQ-52` y `E02-REQ-53`.

### AD-25 — E02 fija el esquema de los catálogos; E09 solo los administra

- **Binds:** E02-S3, E02-S4, E09
- **Prevents:** que E09 diseñe unidades, operadores, ayudantes, gasolineras o almacenes con otra forma y rompa las historias que ya están construidas, y que `E02-S3`/`S4` queden bloqueadas esperando un diseño que no existe.
- **Rule:** `units`, `operators`, `assistants`, `fuel_stations` y `warehouses` se crean en `202612090001_dispatch_catalogs.sql` con las columnas de la tabla de arriba. `E09` construye alta, edición, baja lógica, pantallas y sus propias rutas sin renombrar ni cambiar el tipo o la nulabilidad de las columnas que E02 lee (`id`, `code`/`name`, `full_name`, `lat`, `lng`, `loading_minutes`, `is_active`). Puede agregar columnas nullable en su propia migración.
- **Why:** el esquema es exactamente el contrato que dos épicas podrían implementar de forma incompatible; fijarlo aquí cuesta una migración y ahorra un rediseño.
- Efecto en el tablero: `E02-S3` y `E02-S4` dejan de estar bloqueadas por el diseño de `E09`; siguen necesitando que `E09` cargue los datos para operar de verdad (ver [Spine impact and deferred](#spine-impact-and-deferred)).

### AD-26 — Los avisos del despacho se leen por sondeo hasta que E05 traiga SSE

- **Binds:** E02-S5, E05
- **Prevents:** que nazca un segundo canal de tiempo real (WebSocket o SSE propio) que `E05` tendría que reemplazar, y que el aviso de viaje sin arrancar se convierta en un cron con su propio estado.
- **Rule:** `GET /api/v1/dispatch/board` devuelve los avisos pendientes de `order_board_notices` **más** los viajes `asignado` con `planned_departure_at + interval '20 minutes' < now()`, derivados en la consulta, sin fila propia ni escritor. La web refresca por sondeo cada 30 s mientras `/despacho` está montado. Cuando `E05` entregue SSE (`AD-9`), el mismo endpoint y el mismo cálculo se empujan por el flujo y el sondeo se retira.
- **Why:** el umbral de 20 minutos de `E02-REQ-54` no es configurable y el estado se deduce de `trips`; almacenarlo obligaría a un barrido para poder desactualizarse.
- Cumple `E02-REQ-43` y `E02-REQ-54` sin tocar `AD-9`.

### AD-27 — El tiempo estimado se compone en un solo módulo del backend

- **Binds:** E02-S2, E02-S4, E02-S5, E05, E08
- **Prevents:** que la UI sume servicios por su cuenta y muestre un total que no coincide con el guardado, y que `E05` o `E08` recalculen la duración con otra regla.
- **Rule:** un solo módulo `apps/api/src/dispatch/plan.ts` compone `total_duration_seconds = Σ tramos OSRM + Σ service_minutes`, deriva cada `eta_at` acumulando desde `planned_departure_at` y cierra con `planned_return_at = planned_departure_at + total_duration_seconds`. Los `service_minutes` se congelan al armar: entrega = `company_settings.stop_service_minutes`, comida = 60, almacén = `warehouses.loading_minutes`, gasolinera = 0. `trip_stops.service_minutes` y `trip_planned_routes.service_seconds` guardan el resultado; nadie lo recalcula después. La carga en el centro no entra en el cálculo: el reloj del viaje empieza en la salida.
- **Why:** `E02-REQ-17`, `E02-REQ-34` y `E02-REQ-51` son tres fuentes distintas de tiempo; con dos implementaciones el total impreso y el total auditado se separan.
- **Optimismo declarado de la gasolinera:** el PRD solo declara tiempo para comida y almacén, así que la parada de gasolinera suma 0 y la hora estimada de las paradas posteriores queda corta por el tiempo real de carga. Se acepta a propósito: inventar quince minutos pondría en el plan un número que nadie puede explicar después. Como `service_minutes` es por parada, `E04` puede fijarle un valor sin migración.
- Cumple `E02-REQ-17`, `E02-REQ-18`, `E02-REQ-19`, `E02-REQ-34`, `E02-REQ-35` y `E02-REQ-51`; `INV-13` se mantiene porque el cálculo nunca sale del backend.

### AD-28 — La unidad de un viaje es inmutable; la tripulación se corrige con bitácora

- **Binds:** E02-S5, E03-S5, E05
- **Prevents:** que «corregir tripulación» se convierta en reasignar el vehículo y se pierda la continuidad de la unidad como sujeto del dato operativo; además, que una corrección tardía reescriba evidencia ya firmada o se aplique cuando el veredicto de E05 ya está congelado.
- **Rule:** `PATCH /dispatch/trips/:id/crew` acepta `operatorId`, `assistantIds` y `reason?` opcional (1..500, recortado, vacío→null) y rechaza `unitId` distinto con `409 TRIP_UNIT_IMMUTABLE` en cualquier estado. `asignado` y `en_curso` conservan la regla E02 (incluido `TRIP_OPERATOR_BUSY`). **Extensión aditiva de E03 (`AD-90`, 2026-12-25):** `cerrado` se acepta solo si `trip_verdicts` no existe o `frozen_at IS NULL`, sin evaluar `TRIP_OPERATOR_BUSY`; `cerrado` congelado responde `409 TRIP_VERDICT_FROZEN` y `cancelado` responde `409 TRIP_NOT_EDITABLE_IN_STATUS`. **Enmienda 2026-12-26 (`AD-90`):** tras normalizar `operatorId` (UUID minúsculas), `assistantIds` (conjunto de UUID en minúsculas sin orden ni duplicados) y `reason` (recortado, vacío→null), si no cambia el operador ni el conjunto de ayudantes responde `409 TRIP_CREW_NO_CHANGE` sin insertar `dispatch_events:crew_corrected` ni modificar nada; un motivo distinto con tripulación idéntica también es no-op. Precedencia: validación de forma → `404 TRIP_NOT_FOUND` → `TRIP_UNIT_IMMUTABLE` → estado no editable → `TRIP_CREW_NO_CHANGE` → validación de activos y `TRIP_OPERATOR_BUSY` solo con cambio real → escritura. Cada corrección real inserta en `dispatch_events` el tipo `crew_corrected` con `previous`, `next`, `reason` normalizado, autor y hora; la migración `202612260004` (E03) vuelve `dispatch_events` append-only (`UPDATE`, `DELETE` y `TRUNCATE` rechazados). No se modifican `delivery_events`, `trip_verdicts`, paradas, pedidos, ruta ni horas: la evidencia de entrega queda intacta y el operador de cada evento se resuelve de la tripulación vigente. No requiere migración.
- **Why:** `AD-2` hace de la unidad el sujeto; permitir cambiar el vehículo partiría en dos la historia que `E05` y `E08` necesitan continua. `OQ-6` y `E03-REQ-94`..`104` cierran la corrección de un viaje ya ocurrido mientras E05 aún puede recalcular el veredicto, sin partir la auditoría en dos caminos.
- Cumple `E02-REQ-26`, `E02-REQ-27`, `INV-19` y `E03-REQ-94`..`104`.

### Trazabilidad de los actos manuales

Todo acto del supervisor deja fila en `dispatch_events` con `author_id` de la sesión y hora UTC: `trip_created`, `stops_updated`, `reordered`, `shipment_added`, `shipment_removed`, `special_stop_added`, `crew_corrected` (con `previous`, `next` y `reason` opcional), `trip_started`, `trip_cancelled`, `trip_closed`, `cancellation_concluded`, `shipment_merged`. Desde la migración `202612260004` de `E03`, `dispatch_events` es append-only por trigger: un acto nuevo inserta otro evento y nunca edita ni borra los anteriores. Los cambios de estado de pedido escriben además `order_audit_events` con los dos tipos nuevos `assigned` y `assignment_cancelled`, para que el mostrador los vea en el detalle del pedido que ya consume.

## Stack

E02 **no agrega dependencias**. Reutiliza Fastify 5, `pg`, Zod, `fastify-type-provider-zod`, React 19, Vite y `@vis.gl/react-google-maps` ya fijados por `AD-15` y el diseño de E01.

| Name | Version | Nota |
|---|---|---|
| `osrm-backend` | `ghcr.io/project-osrm/osrm-backend:v6.0.0` | Ya fijado por `AD-13`. El extracto se compila con `osrm-partition` + `osrm-customize` y se sirve con `osrm-routed --algorithm mld`; por eso `/trip` y `/table` están disponibles sin cambiar la infraestructura. |
| `@geokontrol/core` | workspace | Recibe los esquemas de despacho; la API y la web comparten los mismos tipos. |

Si más adelante se necesita `/table` para una matriz de tiempos, también está disponible con MLD; hoy `AD-22` no la usa.

## Spine impact and deferred

### Impacto en `arch-spine-geokontrol.md`

- **Índice de contratos:** registrar o actualizar estas filas, apuntando a este documento y a [contract.yaml](contract.yaml).
  - `Ruta planeada del viaje y corredor de geocercas` (hoy «se detalla en el diseño de E02»): pasa a apuntar aquí, con `AD-22` y `AD-23`.
  - `Ciclo de vida del viaje y arranque por telemetría` (nueva): `E02` produce, `E05` consume y cierra; contrato interno `POST /api/v1/internal/dispatch/trips/start-by-unit`.
  - `Catálogos operativos y parámetros de despacho` (nueva): esquema fijado por `E02` (`AD-25`), administración por `E09`.
  - `Folio del ERP como clave externa`: la fila ya existe y menciona «tablero en E02»; el tablero queda cubierto por `AD-26`.
- **Sin conflicto con `AD-1`..`AD-19`.** Ninguna decisión local debilita un invariante ni una decisión heredada. En particular `AD-26` **no** toca `AD-9`: no se introduce canal de tiempo real, solo sondeo HTTP.

### Obligación que este diseño crea sobre `E09`

`AD-25` mueve el esquema de los catálogos a E02. En consecuencia:

1. `E09` debe construir su CRUD y sus pantallas **sobre las tablas de la migración `202612090001`**, y su diseño de épica debe leer este documento antes de escribir su propio esquema.
2. `E02-S3` y `E02-S4` dejan de estar bloqueadas por el *diseño* de `E09`. Siguen dependiendo de que `E09` cargue unidades, operadores, ayudantes, gasolineras y almacenes para que el flujo funcione en producción; mientras tanto, las pruebas siembran las filas directamente.
3. El ticket de E02 declara hoy «las historias `E02-S3` y `E02-S4` quedan tras ella, espera declarada en sus descripciones». Esa nota queda **desactualizada**: conviene que Sofía la reescriba como «dependen de los datos de E09, no de su diseño». Se deja señalado aquí en lugar de editar el ticket desde el diseño.

### Cambios que el ticket de E02 debe reflejar

Dos decisiones cerradas el 2026-12-09 durante la revisión de este diseño enmiendan el texto de la épica:

- **Origen del reloj del viaje.** `planned_departure_at` es la salida planeada del centro de distribución y es editable; la duración del viaje se cuenta desde la salida real (`started_at`) hasta el cierre, nunca desde el guardado. El ticket y el PRD de la épica hoy no dicen quién fija la hora de salida ni desde cuándo se cuenta el viaje.
- **Alcance de `E02-REQ-46`.** «Eliminar la parada vacía y recalcular la ruta» se cumple completo solo con el viaje `asignado`. Con el viaje `en_curso` se elimina la parada pero el plan no se reescribe, conforme a la propia regla del PRD «el plan no se reescribe: `E05` ajusta con el movimiento real».

Ninguna de las dos cambia el alcance de la épica ni el número de requisitos; ambas precisan cómo se leen.

### Diferido a `bmad-build`

- Estructura interna de `apps/api/src/dispatch/` (rutas, servicio, planificador, repositorios) y de la consola en `apps/web`.
- Asignación de la paleta fija de seis colores y su reparto determinista por envío: es presentación, no se persiste. La paleta todavía no vive en `DESIGN.md`; su adopción es impacto del cierre de UX de E02.
- Textos exactos de los avisos y el formato `V-0n` del folio de viaje, a partir de `trip_number`.
- Elección del doble de `Pool` en memoria frente a la suite real para cada endpoint nuevo.

### Diferido a otras épicas

- **`E05`:** cerrar el viaje (`cerrado`), calcular posición viva, alertas de corredor y llamar al contrato de arranque por unidad. El ancho del corredor sigue abierto (`OQ-8` del padre). `E03` depende de `E05` para el veredicto y su congelamiento (`trip_verdicts.frozen_at`); la corrección de tripulación en `cerrado` se rechaza con `TRIP_VERDICT_FROZEN` una vez congelado. La alerta `arranque_sin_telemetria` y su resolución manual (`POST /api/v1/telemetry/alerts/:id/resolve` con `resolved_by`/`resolved_at`/`resolution_note`) ya resuelven la decisión pendiente de `INV-3`.
- **`E03`:** entregada el 2026-12-25 con el consumo del viaje publicado (paradas, orden, ruta, horas y datos de entrega) con autenticación por dispositivo y cola sin conexión (`AD-5`, `INV-14`), y su extensión aditiva de `PATCH /dispatch/trips/:id/crew` ya reflejada aquí (`AD-28`, `AD-90`). El endpoint `GET /dispatch/trips/:id` de hoy sigue siendo de supervisor; el de la app es de E03.
- **`E04`:** la captura de litros, costo MXN y marca de tanque lleno es independiente del viaje (`E04-OQ-04`) y los kilómetros salen de la telemetría (`E04-OQ-02`); la parada de tipo `gasolinera` no captura datos de combustible. E02 no añade tiempo de servicio a esa parada porque el PRD no lo pide.
- **`E08`:** la comparación del plan contra la trayectoria real, leyendo las versiones de `trip_planned_routes`. La evidencia de entrega de `E03` queda disponible como vista `delivery_event_analysis_v`; su adopción en `E08-REQ-26` sigue en el backlog (`story-adoptar-evidencia-de-e03-en-e08.md`) y no cambia el contrato de E08 en esta pasada.

### Pendientes registrados (no resueltos en esta sincronización)

- **Backlog E03/E02/E05/E08:** `_bmad-output/backlog/story-decisiones-de-costura-e03-e05-e02.md` quedó decidido por el dueño el 2026-12-26 y reflejado en arquitectura/contrato: corrección de tripulación sin cambio real → `409 TRIP_CREW_NO_CHANGE` sin evento (`AD-90`, E02 `v1.2.0`, este documento `v1.3.0`) y señal de cierre sugerido con compuerta completa de `E05` (`AD-89`, E03 `v1.3.0`). `_bmad-output/backlog/story-salida-contractual-para-errores-permanentes-de-cola.md` queda listo para construir con la migración `202612260007`; `_bmad-output/backlog/story-adoptar-evidencia-de-e03-en-e08.md` adopta la evidencia de `E03` en `E08-REQ-26` sin tocar `builder.ts` ahora. La extensión `cerrado`/`reason`/`TRIP_VERDICT_FROZEN` y `TRIP_CREW_NO_CHANGE` de `E02` quedaron documentadas en `contract.yaml` v1.2.0 y en este documento.
- **Retrospectiva E02 (abiertos):** `INV-3` ya quedó resuelto por `E05` (alerta `arranque_sin_telemetria` y `POST /api/v1/telemetry/alerts/:id/resolve` con `resolved_by`/`resolved_at`/`resolution_note`) y se retira de pendientes. La alineación de `EXPERIENCE.md` (`Registrar salida` como cuarta acción del drawer, sin `+ Nuevo viaje`), los mockups en `context` de los planes 2.3/2.4 y el registro de quién ejecutó la verificación en los planes 2.1..2.5 quedan cubiertos por el ticket de documentación `_bmad-output/backlog/story-deuda-abierta-de-e02-documentacion-pruebas-y-refactor.md` (`built`); siguen abiertos la suite de integración ejecutable por historia con aviso local de PostgreSQL (`_bmad-output/backlog/story-suite-integracion-e02-por-historia-y-aviso-local.md`) y el refactor de `trips.ts`/`DispatchPage.tsx` más mapa compartido (`_bmad-output/backlog/story-refactor-despacho-trips-y-dispatchpage.md`).

## Open questions

Ninguna pregunta abierta bloquea el inicio de `E02-S1` ni de `E02-S2`. Los tres supuestos del borrador se cerraron con el dueño el 2026-12-09:

| # | Decisión cerrada |
|---|---|
| 1 | `planned_departure_at` es **editable** y la fija el supervisor en el armado, con la hora actual como valor inicial. Es la hora planeada de **salida del centro**: la duración del viaje se cuenta desde ahí y no desde el guardado, con `started_at` como salida real y `closed_at - started_at` como duración real. La carga en el centro queda fuera de todo cálculo de viaje. |
| 2 | La parada de gasolinera suma **cero** minutos, porque el PRD solo declara tiempo para comida y almacén. Es un optimismo declarado y aceptado; `service_minutes` es por parada y `E04` puede fijarle un valor sin migración. |
| 3 | `conclude-cancellation` acepta `asignado` y `en_curso`, pero **solo recalcula la ruta con el viaje `asignado`**. Con `en_curso` retira el pedido y la parada vacía sin reescribir el plan, porque una ruta recalculada desde el centro a mitad de viaje sería falsa. `E02-REQ-46` se cumple completo antes del arranque; después, `E05` ajusta con el movimiento real. |
| 4 | `POST /trips` exige tripulación completa y no acepta guardados parciales: `E02-REQ-36` rechaza guardar sin operador o sin vehículo y `EXPERIENCE.md` descarta borradores múltiples. |

La decisión 3 acota `E02-REQ-46` por estado del viaje y la 1 precisa el origen del reloj; conviene que Sofía refleje ambas en el ticket de la épica antes de desglosar `E02-S2` y `E02-S5`.
