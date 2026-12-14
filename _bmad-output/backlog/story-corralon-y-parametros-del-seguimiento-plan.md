---
title: 'Corralón y parámetros del seguimiento con alta y edición'
type: feature
ticket: story-corralon-y-parametros-del-seguimiento
created: '2026-12-14'
status: built
baseline_revision: '9c583d3a8d5e695d8740780f77b39e955dc682b9'
route: full
route_source: auto
risk: medium
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
context:
  - '_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo.md'
  - '_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/contract.yaml'
  - '_bmad-output/initiative-geokontrol/ux-system-geokontrol/DESIGN.md'
  - '_bmad-output/initiative-geokontrol/ux-system-geokontrol/EXPERIENCE.md'
  - 'infra/migrations/202612110004_telemetry_geofences_alerts.sql'
  - 'infra/migrations/202612110005_geofences_active_corralon.sql'
  - 'infra/migrations/202612110006_telemetry_settings.sql'
  - 'infra/migrations/202612110010_trip_verdicts.sql'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** REQ-01, REQ-02, REQ-03, REQ-04, REQ-05, REQ-06, INV-9, INV-15, OKR-3

**Problem:** El corralón solo existe si la migración lo sembró cuando el centro ya estaba configurado, y los seis parámetros del seguimiento solo se editan por SQL. Una instalación configurada después de migrar no evalúa corralón, no abre `corralon_fuera_de_hora`, no cierra sola y no mide `KR-3.2`.

**Approach:** Sembrar la geocerca al guardar el centro y exponer en `/admin/empresa` el corralón (pin, radio, nombre) y los seis parámetros, con los rangos `CHECK`, autor y hora por grupo de configuración. El estado de ingesta sigue derivando `corralonConfigured` solo de la geocerca vigente.

## Boundaries & Constraints

**Always:** `INV-9` (un veredicto congelado conserva su `threshold`; cambiar un parámetro no recalcula historia); `INV-15` (una instalación por empresa). Los `CHECK` son la autoridad y se copian en Zod. El índice de un solo corralón activo no se desactiva ni se sortea. Cada grupo de configuración guarda su propio autor y hora, como ya hacen `dist_center_*` y `dispatch_settings_*`.

**Never:** más esquema que la migración aditiva acordada (`company_settings.telemetry_settings_updated_by/at` y `geofences.updated_by`, nullable, sin backfill); el contrato de `GET /telemetry/ingest/status`; la firma o el cuerpo de `closeTrip`, el predicado del cierre, el límite de un corralón activo ni la revisión de E09 fuera de esta pantalla; adelantar la épica de multi-corralón. Guardar el centro no sobrescribe ni duplica un corralón existente.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| REQ-01 | Alta manual | pin 21.10/-101.62, radio 5000 | Una fila con `created_by` y `updated_at` | Sin error |
| REQ-01 | Pin vacío o `(0, 0)` | `lat/lng` nulos, o `0, 0` | `400` con `fields.pin` | No escribe |
| REQ-01 | Radio fuera | 9 o 5001 | `400` con `fields.radiusM` | No escribe |
| REQ-01 | Activo o nombre repetido | `23505` de `geofences_active_corralon_uidx` / `geofences_kind_name_uidx` | `400` con `fields.corralon` / `fields.name`; un solo activo | Traducción, no error de PostgreSQL |
| REQ-02 | Centro sin geocerca | `PUT /admin/company` | Crea `Corralón` en el centro, radio 200; estado `true` | Sin error |
| REQ-02 | Geocerca existente, activa o de baja | Mismo `PUT` con el centro movido | No la pisa ni crea otra | Sin error |
| REQ-02 | Corralón de baja | Guardar en la pantalla | Reactiva la única fila; no crea una segunda | Sin error |
| REQ-03 | Parámetros válidos | cobertura 0,95 y 48 h | Se guardan con autor y hora; el siguiente cierre usa 0,95 | Sin error |
| REQ-03 | Sin auditoría | Fila sembrada por migración, autor nulo | La tarjeta dice «sin cambios desde la instalación» | Sin error |
| REQ-03 | Fuera de rango | corredor 50, cobertura 1,5, hora `25:00` | `400` con el campo | No escribe |
| REQ-04 | Historia inmutable | Cambiar el umbral con veredicto congelado | `threshold`, `evaluated_at`, rutas y viajes intactos | Sin error |
| REQ-01 | Evidencia histórica | Editar el pin con `geofence_events` previos | Los eventos sobreviven, misma llave | Sin error |
| REQ-05 | Estado de ingesta | Sin geocerca / con activa | `false` / `true` | Sin error |
| REQ-05 | Alerta tras el alta | Hora esperada vencida, sin entrada | `runCorralonCheck` abre `corralon_fuera_de_hora` | Sin error |
| REQ-06 | Roles | `supervisor` y `dueño` en los dos `PUT` | `403 FORBIDDEN`; la lectura del estado responde 200 | Sin error |

</frozen-after-approval>

## Code Map

- `packages/core/src/schemas.ts:958-998` — `AdminDispatchSettings*`: patrón de los esquemas nuevos.
- `apps/api/src/admin/catalog-routes.ts:195-227` — `requirePin`, pin fusionado con la fila y `fields.pin`.
- `apps/api/src/admin/company-routes.ts:89-155` — `PUT /admin/company`, donde entra la siembra.
- `infra/migrations/202612140001_telemetry_settings_audit.sql` — migración aditiva nueva; `apps/api/test/infra.test.ts:505-532` fija el patrón de reversibilidad.
- `apps/api/test/api.integration.test.ts:59-79` — `MIGRATION_FILES` aplica la lista explícita: hay que añadir la migración.
- `apps/api/src/app.ts:131-137` — registro de rutas de administración.
- `apps/api/src/telemetry/routes.ts:101-171` — `loadIngestStatus`, ya solo geocerca: no se toca.
- `apps/worker/src/daily.ts:151-170` — `runCorralonCheck` consume hora y tolerancia.
- `packages/telemetry/src/geofences.ts:176-200`, `verdict.ts:167-184` — lectores de parámetros: no se tocan.
- `apps/web/src/lib/api.ts:257-266`, `pages/AdminCompanyPage.tsx:36-163` — cliente y pantalla.
- `apps/web/src/pages/admin/PinCaptureBlock.tsx:8-27` — props del bloque de pin reutilizable.
- `apps/web/src/pages/admin/DispatchSettingsPanel.tsx:100-233`, `CatalogListPanel.tsx:218-257` — franjas y errores de campo.
- Dobles de `Pool` que ejecutan el `PUT` de empresa y revientan ante SQL desconocido: `apps/api/test/admin-catalogs.test.ts:101-663` y `:315-348`, `routes.test.ts:256-283` y `:382`, `orders.test.ts:350-365`, `:828` y `:1001`.
- `apps/api/test/api.integration.test.ts:179-229`, `:5626-5637` (comentario a corregir), `:5560-5721`, `:6362-6375`, `:8494-8565`, `:9020-9046`.
- `apps/web/test/app.test.tsx:221-323` y `:444-540` — dos montajes de la pantalla con `fetch` simulado.

## Tasks & Acceptance

**Execution:**
- [x] `infra/migrations/202612140001_telemetry_settings_audit.sql` — `company_settings.telemetry_settings_updated_by/at` y `geofences.updated_by`, nullable y sin backfill, con su `down` — la excepción a «sin esquema» que el dueño acordó para que guardar el centro no reescriba el autor de los parámetros; actualizar el conteo de migraciones en `AGENTS.md`.
- [x] `packages/core/src/schemas.ts` — `AdminCorralon`, `AdminTrackingSettings`, `AdminTracking` y los dos request estrictos: `lat`/`lng` anulables, radio entero 10..5000, corredor 100..5000, parada 20..1000, hora `HH:MM`, tolerancia 0..720, cobertura > 0 y ≤ 1, reconciliación 1..720 — una sola fuente para API y web.
- [x] `apps/api/src/admin/pins.ts` — mover `requirePin` y añadir `requireCorralonPin`, que rechaza `(0, 0)` con `fields.pin` — una validación, dos consumidores.
- [x] `apps/api/src/admin/catalog-routes.ts` — importar `requirePin` del módulo nuevo — sin cambio de comportamiento.
- [x] `apps/api/src/admin/tracking-settings-routes.ts` — `GET /api/v1/admin/seguimiento` (hora con `to_char(..., 'HH24:MI')`), `PUT .../corralon` (transacción con `FOR UPDATE`; pin fusionado con la fila; inserta o reactiva; `created_by`/`updated_by`; traduce `23505`) y `PUT .../parametros` (`UPSERT` de los seis con el par `telemetry_settings_*`), `roles: ['administrador']`.
- [x] `apps/api/src/app.ts` — registrar las rutas.
- [x] `apps/api/src/admin/company-routes.ts` — `PUT` en `withTransaction` con `INSERT ... SELECT ... WHERE NOT EXISTS (kind='corralon')` y `ON CONFLICT (kind) WHERE kind='corralon' AND is_active DO NOTHING` — siembra sin pisar ni duplicar.
- [x] `apps/api/test/admin-catalogs.test.ts`, `routes.test.ts`, `orders.test.ts` — handler de la siembra en cada doble y una aserción de que el `PUT` de empresa crea el corralón — con el motivo anotado.
- [x] `apps/api/test/tracking-settings.test.ts` — doble con empresa y geocercas: pin vacío y `(0,0)`, radio y rangos, cobertura 0, llave desconocida, roles, `403` de `supervisor` y `dueño`, y un `400` con la clave de cada uno de los dos `23505`.
- [x] `apps/api/test/infra.test.ts` — caso de reversibilidad y forma de la migración nueva — como las demás.
- [x] `apps/api/test/api.integration.test.ts` — añadir la migración a `MIGRATION_FILES`; siembra y estado; no sobrescritura ni segundo activo; corralón de baja que no siembra y se reactiva al guardar; autor y hora por grupo con efecto en el cierre (0,95); congelado y rutas intactas; `geofence_events` sobrevive; alerta tras el alta; lectura por `supervisor` y `dueño`; corregir el comentario de `5626-5637`.
- [x] `apps/web/src/lib/api.ts` — `getTrackingAdmin`, `updateCorralon`, `updateTrackingSettings`.
- [x] `apps/web/src/pages/admin/TrackingSettingsPanel.tsx` — tarjeta de los seis parámetros, calcada de `DispatchSettingsPanel`, con «sin cambios desde la instalación» cuando el autor es nulo.
- [x] `apps/web/src/pages/AdminCompanyPage.tsx` — cargar el seguimiento y montar corralón (nombre, radio, `PinCaptureBlock`, píldora `Corralón configurado`/`Corralón pendiente`) y parámetros.
- [x] `apps/web/test/admin-seguimiento.test.tsx` — guardar, errores de campo desde `fields`, autor nulo y estado reflejado, con `fetch` mockeado.
- [x] `apps/web/test/app.test.tsx` — simular `GET /admin/seguimiento` en los dos montajes (`:221`, `:444`) y acotar la consulta de franjas — motivo anotado.
- [x] Verificar con los comandos de `## Verification`.

**Acceptance Criteria:**
- REQ-01: WHEN se guardan nombre, pin y radio, the system shall persistir una sola fila `kind='corralon'` con autor de alta y hora, y rechazar con `fields.pin` o `fields.radiusM` lo inválido.
- REQ-02: IF se guarda el centro y no existe la geocerca, THEN the system shall crearla con radio 200, sin sobrescribir ni duplicar.
- REQ-03: WHEN se guardan los seis parámetros, the system shall validar los rangos `CHECK` y escribir autor y hora de forma atómica.
- REQ-04: WHEN cambia un parámetro, the system shall no recalcular viajes, rutas ni veredictos guardados, y un veredicto congelado shall conservar su umbral.
- REQ-05: WHEN se consulta el estado de ingesta, the system shall reportar `corralonConfigured` solo desde la geocerca activa.
- REQ-06: WHEN `supervisor` o `dueño` intenta editar, the system shall responder `403 FORBIDDEN` y shall mantener la lectura del estado.

## Implementation Notes

- **Migración `202612140001`.** Tres columnas anulables, sin `NOT NULL` y sin backfill en el `up`; el `down` las revierte en orden inverso con `IF EXISTS`. Ninguna consulta de la pantalla escribe `updated_by` genérico de `company_settings`, así que guardar el centro ya no mueve el pie de los parámetros.
- **`pins.ts`.** `requirePin` se movió tal cual —mensajes y códigos idénticos— y `requireCorralonPin` lo envuelve y añade la regla de `(0, 0)`. El corralón es el único consumidor de la variante estricta.
- **`PUT /admin/seguimiento/corralon`.** La transacción bloquea `ORDER BY is_active DESC, created_at DESC LIMIT 1 FOR UPDATE`; con fila la actualiza y reactiva, sin fila inserta con `created_by = updated_by = actor`. La rama de `UPDATE` borra en la misma transacción `unit_geofence_state WHERE geofence_key = 'corralon:' || $1::text`: es estado derivado, no evidencia; sin eso, mover el pin deja `inside`/`since` viejos y el siguiente punto emite una `salida` o una `entrada` fantasma y puede arrancar o cerrar un viaje. `geofence_events` queda intacto. El `23505` se traduce por el nombre de la restricción (`constraint`) y, si el cliente no lo trae, por el texto: `geofences_kind_name_uidx` → `fields.name`, `geofences_active_corralon_uidx` → `fields.corralon`; un `23505` de otra restricción se relanza.
- **`PUT /admin/seguimiento/parametros`.** Un solo `UPSERT` sin lectura previa: siempre estampa el par `telemetry_settings_*`, porque aquí no hay columnas propias que puedan quedarse quietas sin mentir. Hoy gana el último guardado; el control de concurrencia optimista queda diferido en `deferred-work.md`.
- **Siembra en el `PUT` de empresa.** El `INSERT ... SELECT ... WHERE NOT EXISTS (kind='corralon')` crea el patio con radio 200 y `created_by` del administrador; `ON CONFLICT DO NOTHING` sin objetivo absorbe en la misma sentencia los dos índices únicos —el del único activo y el del nombre—, así la carrera de dos guardados simultáneos no aborta la transacción ni deja la empresa sin persistir. El `WHERE` excluye el centro `(0, 0)` (`NOT ($1::numeric = 0 AND $2::numeric = 0)`; el cast evita `42P08` por tipos deducidos dispares): guardar la empresa responde `200` y simplemente no hay corralón que sembrar. Una geocerca de baja también bloquea la siembra: se reactiva desde su tarjeta, no se duplica.
- **Dobles de `Pool`.** Los tres que ejecutan el `PUT` de empresa aprendieron la siembra y guardan las filas de `geofences`; cada uno asserta que el primer guardado crea una sola geocerca con radio 200 y que el segundo no la duplica. En `admin-catalogs.test.ts` el segundo guardado se hace con el mismo centro para no mover el snapshot que la prueba compara después.
- **Suite de integración.** El caso E09-S4 es autosuficiente y no toca lo que no creó: fotografía las filas de corralón previas y las restaura en el `finally`; fotografía los `id` de `alerts` al empezar y en el `finally` borra solo las `corralon_fuera_de_hora` ausentes de esa foto (sin `DELETE` globales por tipo); usa fecha operativa y folio aleatorios por corrida para su viaje cerrado y el siguiente folio libre del día para el viaje del evaluador. Crea el centro, el corralón, una unidad con `geofence_events` y un viaje `en_curso` con su ruta planeada, cierra con `closeTrip` para leer el umbral 0,95, congela el veredicto, cambia el umbral y comprueba —también llamando a `evaluateTripVerdict`— que el juicio guardado, el viaje y la ruta quedan intactos (`written: false`). Llama a `evaluateGeofences` con un punto dentro del pin sembrado y otro fuera: el segundo devuelve `startTrip` y la `salida` de `corralon:<id>` existe, así que la geocerca de la siembra la consume el evaluador. Inserta una fila de `unit_geofence_state` antes de editar el pin y afirma que desaparece. Fuerza un `23505` real del índice del nombre por la ruta (segundo corralón de baja con otro nombre + `PUT` del activo con ese nombre → `400` con `fields.name`). La unidad de la evidencia y la del evaluador no se borran —`geofence_events` es append-only (`INV-17`)—: se retiran del barrido con `is_active = false`; el viaje del evaluador queda referenciado por la evidencia y se cancela en la limpieza. `company_settings` se restituye entero desde un snapshot en el `finally`.
- **Web.** `TrackingSettingsPanel` copia la estructura de `DispatchSettingsPanel` sin el estado «cambios sin guardar» (la pantalla de empresa no tiene pestañas), acepta la coma decimal en la cobertura y exige el mismo mínimo `0,0001` que Zod; «Guardar parámetros» se deshabilita mientras no haya cambios. En `AdminCompanyPage`, `loadTracking` es la lectura compartida por el montaje y por el botón «Reintentar» del aviso de fallo (lee, aplica, limpia `trackingFailed` y maneja `trackingLoading`). El envío del corralón queda bloqueado y deshabilitado mientras `trackingLoading || tracking === null`. Tras guardar la empresa con corralón ausente solo se relee el corralón —`settings` conserva su identidad para que el panel no se reinicie— y los campos se hidratan solo si están intactos (nombre `Corralón`, radio `200`, pin vacío). El pie del corralón muestra «—» mientras la lectura no esté resuelta; los errores de nombre y radio se limpian al teclear. La píldora solo aparece con la lectura resuelta, y el bloque de pin se remonta con una clave por corralón para encuadrar el pin guardado; su nota es la del patio («Este pin es el patio…»), pasada como prop a `PinCaptureBlock`.
- **`app.test.tsx`.** Los dos montajes de empresa simulan `GET /admin/seguimiento`; la franja de éxito se acota a su texto porque la pantalla ahora monta una segunda franja, el disparador del mapa se busca con `findAllByTestId` porque el bloque de pin del corralón monta su propio `APIProvider`, y el montaje con mapas simulados invoca `window.gm_authFailure` para afirmar que el bloque de pin también cae al respaldo por la cadena de manejadores.

## Plan Change Log

- 2026-12-14 — `PUT .../corralon` borra `unit_geofence_state` de `corralon:<id>` en la rama de `UPDATE`: el estado de geocerca es derivado y una edición del pin lo invalida; la evidencia de `geofence_events` no se toca. La siembra tampoco crea corralón cuando el centro guardado es `(0, 0)`.
- 2026-12-14 — La cobertura mínima exige `≥ 0.0001` en Zod y en la validación en línea, no solo `> 0`: `NUMERIC(5,4)` guarda `0,00001` como `0` y el veredicto lee cualquier `≤ 0` como `0,80`, así que aceptarla era una mentira silenciosa. El mensaje del campo lo dice.
- 2026-12-14 — La siembra usa `ON CONFLICT DO NOTHING` sin objetivo: absorbe en la misma sentencia el índice del único activo y el del nombre, y no hay `try/catch` que deje la transacción abortada con un `200`.
- 2026-12-14 — La tarjeta del corralón no pinta píldora mientras la lectura está en vuelo o falló, remonta el bloque de pin con una clave estable por corralón para encuadrar el pin guardado, y solo relee el seguimiento tras guardar la empresa cuando antes no había corralón. `PinCaptureBlock` acepta la nota del pie como prop con el texto del catálogo por defecto.
- 2026-12-14 — El doble de `admin-catalogs.test.ts` ejecuta el segundo `PUT` de empresa con el **mismo** centro: mover el centro hacía fallar la comparación final de la fila de empresa que la prueba ya tenía, y el objetivo de la aserción es que no se duplique el corralón, no que se mueva el centro.
- 2026-12-14 — El caso E09-S4 arranca y termina sin geocerca (`DELETE FROM geofences WHERE kind='corralon'`) para probar la siembra desde cero: la suite de ingesta y la de geocercas ya borraban y recreaban el patio, así que el orden no cambia para ellas.
- 2026-12-14 — La limpieza del caso E09-S4 no borra `geofence_events`: el disparador de `INV-17` lo prohíbe. La unidad que produjo la evidencia se desactiva en vez de borrarse, y el `finally` deja la restauración de `company_settings` al final para que un fallo previo no salte la limpieza.

## Review Triage Log

- Ronda 1 (lente quick, 2026-12-14). 9 hallazgos: 2 medium, 0 high, 7 low, 1 rechazado en parte.
- `company-routes.ts:155-177` — **medium · patch** — verificado: un `23505` capturado en JS deja la transacción abortada y `withTransaction` responde 200 sin persistir la empresa; el `ON CONFLICT` dirigido no absorbe el índice del nombre.
- `schemas.ts` (cobertura) — **medium · patch** — verificado: `gt(0)` admite `0.00001`, `NUMERIC(5,4)` lo guarda como `0` y el veredicto lo lee como `0,80`, justo la mentira que la decisión prohíbe.
- `AdminCompanyPage.tsx:301` — **medium · patch** — verificado: la relectura tras guardar la empresa reemplaza `tracking` y el panel resiembra sus valores, perdiendo lo tecleado.
- `AdminCompanyPage.tsx:149-155` — **medium · patch** — verificado: `trackingFailed` solo se limpia en el efecto inicial; una lectura fallida deja las dos tarjetas deshabilitadas para siempre.
- `AdminCompanyPage.tsx` + `PinCaptureBlock.tsx:81-95` — **medium · patch** — verificado: el bloque monta con valores vacíos y fija `frameCenter` al montar, así que el mapa del corralón no encuadra el pin guardado.
- `AdminCompanyPage.tsx:234-244` — **low · patch** — verificado: el manejador de `gm_authFailure` de la página no encadena el del bloque hijo y lo sobrescribe.
- `PinCaptureBlock.tsx:163-165` — **low · patch** — verificado: la nota fija «se guarda una sola vez» describe otro consumidor y contradice la tarjeta del corralón, que sí se edita.
- `story-...md:35` y ADR — **low · patch** (solo la línea `Must not change`) — la excepción ya está registrada como Decision fechada en el mismo ticket y el dueño eligió el ticket, no `docs/decisions/`, como registro; queda corregir la línea que aún dice que el esquema no cambia.
- `AdminCompanyPage.tsx:222` — **low · patch** — verificado: mientras carga o tras fallar la lectura la píldora dice «Corralón pendiente», afirmando una ausencia que no se conoce.

**Ronda 2 (2026-12-14)** — todos los puntos verificados y aplicados con el cambio más pequeño; dos diferidos.

- `tracking-settings-routes.ts` (rama `UPDATE` de `PUT .../corralon`) — **patch**: borra `unit_geofence_state WHERE geofence_key = 'corralon:' || $1::text` en la misma transacción; `geofence_events` intacto. Cubierto por el doble (`clearedStateKeys`) y por el caso E09-S4 (fila de estado insertada antes de editar el pin y ausente después).
- `company-routes.ts` (siembra) — **patch**: `AND NOT ($1::numeric = 0 AND $2::numeric = 0)` en el `WHERE` (el cast explícito es necesario: sin él PostgreSQL responde `42P08` por tipos deducidos dispares entre la columna `lat` y el literal `0`). El `PUT` de empresa con centro `(0, 0)` responde `200` y no crea corralón.
- `AdminCompanyPage.tsx` — **patch**: (a) `loadTracking` reutilizable por el montaje y por «Reintentar» dentro del aviso de fallo; (b) el envío del corralón se bloquea y deshabilita con `trackingLoading || tracking === null`; (c) tras guardar la empresa sin corralón previo se relee solo el corralón, conservando la identidad de `settings`, e hidrata los campos solo si están intactos (nombre `Corralón`, radio `200`, pin vacío), siguiendo el valor vivo con un `ref`; (d) el pie del corralón muestra «—» mientras `!corralonKnown`; (e) los errores de nombre y radio se limpian al teclear. Cubierto en `admin-seguimiento.test.tsx` (lectura fallida con «Reintentar», empresa sin corralón que hidrata, empresa con corralón que no relee ni pisa lo tecleado).
- `TrackingSettingsPanel.tsx` — **patch**: «Guardar parámetros» deshabilitado cuando `!dirty`; el caso que edita un campo para provocar el `400` del servidor ahora ensucia el formulario primero.
- `tracking-settings.test.ts` — **patch**: GET sin fila de `company_settings` (valores por defecto y `corralon: null`), GET con el único corralón de baja (`isActive: false`), `PUT .../parametros` sin fila de empresa que la crea, y dos guardados con los mismos valores por dos administradores distintos (el segundo queda como autor). El doble aprende el `DELETE` de `unit_geofence_state`.
- `api.integration.test.ts` (E09-S4) — **patch**: fotografía y restaura las filas de corralón previas; fotografía los `id` de `alerts` y en el `finally` borra solo las `corralon_fuera_de_hora` creadas por la corrida; fecha y folio aleatorios por corrida para el viaje cerrado (y el siguiente folio libre del día para el del evaluador); `evaluateTripVerdict` tras congelar y cambiar el umbral con `written: false` y campos intactos; consumo del corralón sembrado por `evaluateGeofences` (punto dentro, punto fuera → `startTrip` y `salida` de `corralon:<id>`); estado de geocerca borrado al editar el pin; `23505` real del índice del nombre por la ruta → `400` con `fields.name`. El viaje del evaluador queda referenciado por la evidencia append-only: se cancela en la limpieza en vez de borrarse.
- `admin-seguimiento.test.tsx` — **patch**: empresa guardada sin corralón que relee, hidrata y pasa a configurado; empresa con corralón y nombre tecleado que no relee ni pisa; lectura fallida sin píldora, con el guardado deshabilitado y «Reintentar» que recarga; validación en línea de cobertura `0,00001` y hora `25:00` sin `PUT` a `/parametros`; corralón de baja con aviso, campos hidratados y paso a configurado al guardar; nota del pin del corralón. Se corrigió el comentario del caso del corralón duplicado, que atribuía a ese caso la prueba de la baja.
- `app.test.tsx` — **patch**: el montaje con mapas simulados invoca `window.gm_authFailure` y afirma que el bloque de pin del corralón también cae al respaldo (`map-fallback`), gracias a la cadena de manejadores.
- `deferred-work.md` — **diferido**: (1) control de concurrencia optimista en `PUT /admin/seguimiento/parametros` (hoy gana el último); (2) deriva del contrato (`contract.yaml`: migración aditiva y rutas `/admin/seguimiento`) y del ticket («cinco parámetros»), que pertenece a `story-reconciliar-contrato-del-seguimiento.md`.

## Design Notes

- **Autor y hora por grupo:** la migración `202612140001` añade `company_settings.telemetry_settings_updated_by/at` y `geofences.updated_by`, nullable y sin backfill, igual que `dist_center_*` y `dispatch_settings_*`. Guardar la empresa ya no mueve el autor de los parámetros. Con los dos nulos la tarjeta dice «sin cambios desde la instalación»; en el corralón, `updated_by` pinta el último cambio y, sin él, el autor del alta (`created_by`), que también puede ser nulo cuando lo sembró la migración.
- **Una sola fila:** el corralón es recurso único. La transacción bloquea `ORDER BY is_active DESC, created_at DESC LIMIT 1 FOR UPDATE`; si existe lo actualiza y reactiva —el índice prohíbe un segundo activo y la pantalla no ofrece baja—; si no, inserta. Sin fila, `FOR UPDATE` no bloquea: dos guardados simultáneos pueden chocar y el perdedor recibe el `400` del índice, que es la traducción pedida; no se silencia la carrera.
- **Validación:** `lat`/`lng` viajan anulables y la ruta valida el pin fusionado con la fila, como el catálogo, para que el pin vacío y `(0, 0)` respondan ambos en `fields.pin`.
- **Parámetros:** siempre se estampan autor y hora, a diferencia del despacho, que omite la escritura con valores iguales: aquí no hay columnas de auditoría propias que puedan quedarse quietas sin mentir.
- **Suite compartida:** los tres dobles de `Pool` que ejecutan el `PUT` de empresa hoy solo conocen `INSERT INTO company_settings`; con la siembra necesitan el handler y `BEGIN/COMMIT`. En `api.integration.test.ts` la suite de geocercas ya reusa el corralón activo (`6362-6375`) y lo borra al probar la ausencia (`7368`), así que ningún caso se invierte.

## Verification

**Commands:**
- `pnpm -r typecheck` -- expected: sin errores.
- `pnpm build` -- expected: completo; deja `core` fresco.
- `pnpm --filter @geokontrol/web test` -- expected: verde con la suite nueva.
- `docker run -d --rm --name gktest-pg -e POSTGRES_USER=geokontrol -e POSTGRES_PASSWORD=change_me_local_dev_password -e POSTGRES_DB=gktest -p 55432:5432 postgres:18-alpine` y `TEST_DATABASE_URL=postgres://geokontrol:change_me_local_dev_password@localhost:55432/gktest?sslmode=disable pnpm --filter @geokontrol/api test` -- expected: verde salvo los fallos conocidos por reloj cerca de la medianoche; reportar la hora.
