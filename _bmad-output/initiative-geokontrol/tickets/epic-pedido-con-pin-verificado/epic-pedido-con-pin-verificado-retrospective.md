---
epic: epic-pedido-con-pin-verificado
date: 2026-12-08
verdict: accepted-with-open-items
criteria: declared
headless: false
---

# Retrospectiva — E01: Pedido con pin verificado

## Epic summary

- **Épica revisada:** [`epic-pedido-con-pin-verificado.md`](epic-pedido-con-pin-verificado.md) (`E01`, capacidad `CAP-1`, habilita `OKR-1 / KR-1.1`).
- **Tickets y estado actual (`tickets.py status`):**
  - `1.1` (`story`): *Sesión segura, cuentas y centro de distribución* — `status: built`, `state: review`, `risk: high`, `covers: [E01-REQ-16..21]`, `invariants: [INV-15]`.
  - `1.2` (`story`): *Captura de pedido con pin verificado y primer ETA* — `status: built`, `state: review`, `risk: high`, `covers: [E01-REQ-01, 05, 06, 07, 22]`, `okrs: [OKR-1]`, `invariants: [INV-11, INV-12, INV-13]`.
  - `1.3` (`story`): *Autocompletado, historial de pines y entrega conjunta* — `status: built`, `state: review`, `risk: medium`, `covers: [E01-REQ-02, 03, 04, 08, 09, 10]`, `invariants: [INV-12]`.
  - `1.4` (`story`): *Corrección de captura y cancelación en mostrador o solicitada* — `status: built`, `state: review`, `risk: medium`, `covers: [E01-REQ-11..15]`, `invariants: [INV-12, INV-15]`.
- **Tickets sin terminar (`pending_tickets`):** ninguno (`[]`). Las 4 historias quedaron en `status: built` (`state: review`, aún pendientes de cierre formal por Product Owner).
- **Cobertura (`tickets.py trace`):** `clean: true`, `refined: true`; `22/22` requisitos (`E01-REQ-01`..`22`) cubiertos; `0` `uncovered_ids`, `0` `parked_ids`, `0` `dangling_covers`, `0` `dangling_invariants`, `0` `covers_drift`, `0` `missing_context`; `OKR-1` mapeado vía `E01-REQ-07` y `E01-REQ-22` en historia `1.2`.
- **Rangos Git por plan (`baseline_revision` + `git_evidence.py`):**
  - `1.1`: `baseline_revision: NO_VCS` — apartado de la atribución por baseline conforme a `evidence-gathering.md` (el monorepo inicial entró al repo en `0b42cf6`, seguido de ajustes CI/proxy hasta `f932c79`).
  - `1.2`: `f932c79e5c18df31eb976c0bba7419ffb1b1b7b0..08502d06f4f9514ac55f8faeb82d99d3e6e7c18c` — `2` commits (`08502d0`, `8a7eab3`), `0` merges, `22` archivos medidos (`0` `binary_revisions`).
  - `1.3`: `08502d06f4f9514ac55f8faeb82d99d3e6e7c18c..399d13cf66dd8c322e9a28a69ac1e3a788ea63c8` — `5` commits (`575bdeb`, `ae73171`, `7c6adcc`, `a495103`, `399d13c`), `0` merges, `24` archivos medidos (`0` `binary_revisions`; incluye cambios post-S3 en `MostradorPage.tsx`, `orders-routes.ts` y migración `0004` para `Referencias`, viewport `100dvh` y auto-cierre 4s).
  - `1.4`: `399d13cf66dd8c322e9a28a69ac1e3a788ea63c8..179856ad3e3d050eebd059deefb4bafe6628c218` (`HEAD`, rango inferido por corte final) — `2` commits (`5ce655a`, `179856a`), `0` merges, `23` archivos medidos (`0` `binary_revisions`; `179856a` incluye además los ajustes post-cierre sobre S2/S3: `Referencias` de 1 línea, Places sobrescribible + zoom `16` y vista previa efímera `routeGeometry` + `fitBounds`).
- **Inventario de evidencia y brechas:**
  - Leídos `epic-pedido-con-pin-verificado.md`, los 4 archivos de historia y los 4 planes, `prd-epic-pedido-con-pin-verificado.md`, `arch-epic-pedido-con-pin-verificado.md`, `contract.yaml`, `EXPERIENCE.md`, `ux-system-geokontrol/EXPERIENCE.md` y `.memlog.md`.
  - No existe retrospectiva previa (`E01` es la primera épica del árbol).
  - Existen registros de sesión y subagentes (`1.1`..`1.4` y revisores `quick`) vinculados a esta conversación (`bc1d4587-3400-44cc-945a-2caa48ade7eb`), con los `## Review Triage Log` preservados en los cuatro planes.

## Findings

### Aggregate views (E01 completo)

- **Architecture delta:** Fronteras limpias entre `packages/core`, `apps/api`, `apps/worker` y `apps/web` sin importaciones circulares (`import` graph verificado sobre todos los `.ts`/`.tsx`). `1.4` extrajo correctamente avisos en [board-notices-routes.ts](../../../../apps/api/src/notices/board-notices-routes.ts) en lugar de mezclarlos en [orders-routes.ts](../../../../apps/api/src/commercial/orders-routes.ts); `INV-11` (OSRM solo interno en API) e `INV-15` (cero `empresa_id` en migraciones `0001`..`0005`) se mantuvieron íntegros.
- **God-class / crecimiento de archivos entre historias (deuda acumulada):**
  - `apps/web/src/pages/MostradorPage.tsx` creció a **2,525 líneas** (`950` en `1.2` -> `+491/-27` en `1.3` -> `+1,348/-55` en `1.4` + post-`1.4`), concentrando en un solo archivo mapa Google/SVG, autocompletado Places/OSRM, captura + entrega conjunta, pestaña `Pedidos del día`, `detail-drawer` y modal de cancelación. *Disposición:* **Deferir** a refactorización local antes o al tocar `/mostrador`.
  - `apps/api/src/commercial/orders-routes.ts` creció a **1,306 líneas** (`500` en `1.2` -> `+332/-40` en `1.3` -> `+617/-1` en `1.4`). Las suites de prueba paralelas crecieron en espejo: `apps/api/test/orders.test.ts` (**2,013 líneas**) y `apps/web/test/mostrador.test.tsx` (**1,669 líneas**). *Disposición:* **Deferir** a división por sub-módulos en mantenimiento comercial.
- **Duplication map y pattern divergence:**
  - [AdminCompanyPage.tsx](../../../../apps/web/src/pages/AdminCompanyPage.tsx#L7-L11) y [MostradorPage.tsx](../../../../apps/web/src/pages/MostradorPage.tsx#L53-L60) duplican `getDefaultCenter()` y la lógica de mapa SVG fallback; además [AdminCompanyPage.tsx](../../../../apps/web/src/pages/AdminCompanyPage.tsx#L314-L341) monta `<APIProvider>` sin `MapErrorBoundary` ni `onError` para activar su SVG fallback ante fallo asíncrono de carga de Google Maps (corregido solo en `MostradorPage.tsx` durante `1.2`). *Disposición:* **Fix now / Defer (propuesto como acción en `apps/web`)**.
- **Spec-to-implementation reconciliation:**
  - Los ajustes solicitados por el usuario tras el cierre de `1.3` y `1.4` (`Referencias`, viewport `100dvh`, auto-cierre 4s, Places sobrescribible + zoom `16`, vista previa efímera `routeGeometry` + `fitBounds`) quedaron trazados por vía ligera en `arch-epic`, `contract.yaml`, `EXPERIENCE.md`, `epic-pedido-con-pin-verificado.md` y `Plan Change Log` de `1.2`/`1.3`, pero **aún están pendientes** en [`prd-epic-pedido-con-pin-verificado.md`](prd-epic-pedido-con-pin-verificado/prd-epic-pedido-con-pin-verificado.md#L56-L60) (donde `E01-UJ-1` conserva la redacción previa) y la sincronización ya diferida en [`.memlog.md`](.memlog.md#L14) hacia [`ux-system-geokontrol/EXPERIENCE.md`](../../ux-system-geokontrol/EXPERIENCE.md).

### Diff-scope review (`bmad-review`: lentes adversarial, edge-case, verification-gap)

Todos los hallazgos siguientes provienen de la pasada `bmad-review` sobre `0b42cf6..179856a` enfocada en fronteras entre historias y fueron verificados directamente contra los archivos primarios:

#### Alta prioridad (`high`)

1. **`ordersLoading` queda bloqueado en `true` si un refresco silencioso aborta una carga activa** (`1.2`/`1.3` <-> `1.4`)
   - **Fuente:** [`MostradorPage.tsx`](../../../../apps/web/src/pages/MostradorPage.tsx#L608-L652) (`fetchOrdersList`), invocado desde líneas `705-708`, `1193`, `1204`, `1251` y `1259`.
   - **Evidencia:** Cuando `fetchOrdersList({ ..., silent: true })` (tras guardar o cancelar en el drawer) aborta una carga previa no silenciosa, la primera llamada sale por `ordersListSeqRef.current !== seq` en `finally` (`line 646`) sin apagar `ordersLoading`, y la segunda llamada omite `setOrdersLoading(false)` porque `!opts.silent` es falso. La tabla queda oculta bajo `"Cargando pedidos del día..."`.
   - **Disposición:** *Fix now* (remediación propuesta) / *Lección:* centralizar estado de carga derivado de peticiones activas o apagar `ordersLoading` en `silent` cuando ya estaba encendido.

2. **`joint_delivery_group_id` huérfano en el pedido sobreviviente tras cancelar su pareja** (`1.3` <-> `1.4` <-> `E02`)
   - **Fuente:** [`orders-routes.ts`](../../../../apps/api/src/commercial/orders-routes.ts#L710-L721) y [`orders-routes.ts`](../../../../apps/api/src/commercial/orders-routes.ts#L1271-L1298) (`POST /api/v1/orders/:id/cancel`).
   - **Evidencia:** `POST /orders/:id/cancel` limpia `joint_delivery_group_id = NULL` solo en la fila cancelada sin comprobar si en `current.joint_delivery_group_id` quedó únicamente 1 pedido activo. El pedido sobreviviente sigue exponiendo un `jointDeliveryGroupId` de un solo miembro hacia `E02`. (Además `POST /orders` enlaza `targetOrder` sin evento de auditoría en el pedido destino).
   - **Disposición:** *Fix now* (remediación propuesta antes de abrir `E02`) / *Lección:* revisar invariantes simétricas entre historias sobre relaciones multi-fila.

3. **Falta de `VITE_APP_TIMEZONE` en `proxy.Dockerfile` / `docker-compose.yml` produce deriva de día operativo web vs API** (`1.1` <-> `1.2` <-> `1.4` <-> `infra/`)
   - **Fuente:** [`MostradorPage.tsx`](../../../../apps/web/src/pages/MostradorPage.tsx#L44-L45), [`proxy.Dockerfile`](../../../../infra/proxy.Dockerfile#L5-L12), [`docker-compose.yml`](../../../../infra/docker-compose.yml#L67-L103) y [`config.ts`](../../../../apps/api/src/config.ts#L37).
   - **Evidencia:** `api` y `worker` reciben `APP_TIMEZONE` en ejecución, pero `proxy.Dockerfile` no declara `ARG VITE_APP_TIMEZONE`, compilando el frontend siempre con `'America/Mexico_City'`. En cualquier despliegue con otra zona horaria, el corte de fecha `min={todayInTz}` y horas locales divergirán del backend cerca de medianoche.
   - **Disposición:** *Fix now* / *Lección:* exigir en `AD`/checklists que toda `import.meta.env.VITE_*` declarada en `apps/web` tenga `ARG` + `ENV` en `infra/proxy.Dockerfile` y `build.args` en `docker-compose.yml`.

#### Prioridad media (`medium`)

4. **Carrera en `handleSaveOrderChanges` / `handleConfirmCancelModal` si el usuario cambia de fila durante la petición** (`1.4` UI)
   - **Fuente:** [`MostradorPage.tsx`](../../../../apps/web/src/pages/MostradorPage.tsx#L1075-L1269).
   - **Evidencia:** Ambas funciones capturan `activeOrderDetail.id` antes del `await` y luego escriben `setSelectedOrderDetail(res.order)` y llaman `loadOrderDetail(res.order.id)` sin verificar si `selectedOrderId` cambió a otra fila mientras la mutación viajaba.
   - **Disposición:** *Fix now* (o *Defer* si se acepta antes de `E02`, bloqueando cambio de fila o validando `selectedOrderId`).

5. **El refresco silencioso tras editar/cancelar en drawer descarta filas paginadas (`handleLoadMoreOrders`)** (`1.4` paginación <-> drawer)
   - **Fuente:** [`MostradorPage.tsx`](../../../../apps/web/src/pages/MostradorPage.tsx#L634-L635), `L1092-L1126`, `L1193`, `L1251`.
   - **Evidencia:** `fetchOrdersList({ ..., silent: true })` sobrescribe `ordersList` y `ordersNextCursor` con la página 1, perdiendo filas ya cargadas con cursor.
   - **Disposición:** *Defer* (actualizar la fila en memoria o re-consultar el rango visible en lugar de truncar a página 1).

6. **`AuthContext.distributionCenter` y `todayInTz` desactualizados en sesiones largas de `/mostrador`** (`1.1` <-> `1.2` <-> post-`1.4`)
   - **Fuente:** [`AuthContext.tsx`](../../../../apps/web/src/auth/AuthContext.tsx#L58-L92), [`MostradorPage.tsx`](../../../../apps/web/src/pages/MostradorPage.tsx#L324), `L498`, `L1327`.
   - **Evidencia:** Si un administrador mueve el centro en `/admin/empresa` con `/mostrador` abierto, el pin `CD` y `PlacesSearchControl` conservan el valor previo mientras `RoutePreviewOverlay` usa `validation.distCenterLat/Lng` actualizado; además `todayInTz` se memoiza con `[]` y no se refresca al cruzar medianoche.
   - **Disposición:** *Defer*.

7. **Editar `customerName` tras elegir un `pin-chip` mantiene domicilio, pin y `validationId` del cliente previo** (`1.2` <-> `1.3`)
   - **Fuente:** [`MostradorPage.tsx`](../../../../apps/web/src/pages/MostradorPage.tsx#L798-L816) (`handleCustomerNameChange`) y `L893-L906`.
   - **Evidencia:** Al cambiar manualmente `Cliente *`, se limpian `selectedCustomer`, `selectedDeliveryPointId`, teléfono auto-rellenado y referencias auto-rellenadas, pero permanecen `deliveryAddressText`, `pin` y `validation` del cliente anterior.
   - **Disposición:** *Defer* (decidir si al cambiar de cliente tras elegir chip se limpian también domicilio/pin auto-rellenados).

8. **`PATCH /api/v1/orders/:id` registra evento `'edited'` vacío (`changes: {}`) cuando los valores enviados coinciden con BD** (`1.4` API)
   - **Fuente:** [`orders-routes.ts`](../../../../apps/api/src/commercial/orders-routes.ts#L1153-L1228).
   - **Evidencia:** `EMPTY_PATCH_PAYLOAD` valida presencia (`!== undefined`), pero si los valores normalizados igualan a la fila actual, `UPDATE orders` e `INSERT INTO order_audit_events ('edited', '{"changes":{}}')` siguen ejecutándose.
   - **Disposición:** *Defer*.

9. **`AdminCompanyPage` sin paridad de fallback SVG de Google Maps y alertas simultáneas en fallo de `refreshMe()`** (`1.1` <-> `1.2`)
   - **Fuente:** [`AdminCompanyPage.tsx`](../../../../apps/web/src/pages/AdminCompanyPage.tsx#L122-L125), `L313-L341`, `L360`.
   - **Evidencia:** No usa `MapErrorBoundary` ni `onError` en `<APIProvider>`, deja la marca `CD` fija en `(350, 210)` en SVG y asigna `okMessage` antes de `await refreshMe()`.
   - **Disposición:** *Defer* (combinable con extracción del componente de mapa compartido).

10. **Brecha de verificación en PostgreSQL 18 para filtros/cursor de `GET /orders` y `GET /board-notices`** (`1.2` <-> `1.4`)
    - **Fuente:** [`api.integration.test.ts`](../../../../apps/api/test/api.integration.test.ts#L1125-L1133), `L1226-L1243`.
    - **Evidencia:** `q`, `status`, `date`, `cursor` y `since` solo se ejercitan contra el pool en memoria de `orders.test.ts`; en PG18 real solo se prueba `?limit=1`, `?status=pending` y `?noticeType=...`.
    - **Disposición:** *Fix now* (añadir casos reales en `api.integration.test.ts`) / *Lección:* prohibir que los filtros/paginación SQL complejos queden cubiertos solo por dobles en memoria.

#### Prioridad baja (`low`)

11. **Dropdown de autocompletado de clientes sin cierre con `Escape`/blur/clic externo y búsqueda sin *debounce*** (`1.3` UI)
    - **Fuente:** [`MostradorPage.tsx`](../../../../apps/web/src/pages/MostradorPage.tsx#L798-L850), `L1592-L1626`.
    - **Disposición:** *Defer*.

12. **Brecha de verificación en `fitBounds`/cámara controlada y nota de inodo en `osrm-build-extract.sh`** (post-`1.4` <-> `infra/`)
    - **Fuente:** [`mostrador.test.tsx`](../../../../apps/web/test/mostrador.test.tsx#L1046), [`osrm-build-extract.sh`](../../../../infra/scripts/osrm-build-extract.sh#L126-L130), [`docker-compose.yml`](../../../../infra/docker-compose.yml#L47-L48).
    - **Evidencia:** El mock `useMap` no dispara `onCenterChanged`/`onZoomChanged` tras `fitBounds`, ni verifica reseteo de `placesSessionKey` en `201`; además `osrm-build-extract.sh` reemplaza `infra/osrm-data` por `mv`, cambiando el inodo montado hasta recrear el contenedor `osrm` (`docker compose up -d --force-recreate osrm`).
    - **Disposición:** *Defer* (documentar recreación de `osrm` en `infra/README.md` / script).

## Behavior verification

- **Entorno Compose local verificado en vivo (`infra/docker-compose.yml`):** los 5 contenedores (`postgres:18-alpine` healthy, `osrm-backend:v6.0.0`, `api`, `worker`, `proxy` en `127.0.0.1:8088`) operativos tras todas las compilaciones; sondeo directo registró `api_health=200 {"status":"ok"}`, `osrm_internal=200` (extracto `mexico-latest.osm.pbf` con `CD_LAT=23.743508`, `CD_LNG=-103.986528`), `web=200` en `http://127.0.0.1:8088/` y `api_me=401` (`UNAUTHORIZED`).
- **Flujos funcionales ejercitados:** el usuario confirmó pruebas en navegador web tanto tras `1.3` + `Referencias`/`100dvh`/4s como tras `1.4` + Places/zoom + vista previa de ruta con `fitBounds`, y las suites automatizadas más recientes tras el último cambio de código (`task-1098`, `task-1099`) pasaron al 100 %: `pnpm -r typecheck`, `@geokontrol/core` (`15/15`), `@geokontrol/api` con PostgreSQL 18 (`25/25` en 5 archivos), `@geokontrol/web` (`21/21` en 2 archivos) y `vite build`. *Nota de alcance:* en la sesión actual no se volvió a correr `dbmate down/up` completo ni pruebas en un navegador headless contra Compose; esos flujos descansan en las pruebas de usuario en navegador y la suite Vitest/PostgreSQL 18.

## Team discussion (`bmad-party-mode`)

- **Sesión ejecutada (`installed`, modo `session`):** Mary (📊), John (📋), Sofia (🎯), Sally (🎨), Winston (🏗️), Amelia (💻) y Smithy (⚒️) debatieron los hallazgos transversales verificados en Fase 2.
- **Puntos clave acordados hacia Fase 4:**
  - Priorizar correcciones quirúrgicas inmediatas (**Paquete B**) sobre riesgos reales entre historias (`ordersLoading` bloqueado por refresco silencioso, `joint_delivery_group_id` huérfano hacia `E02`, `VITE_APP_TIMEZONE` faltante en `proxy.Dockerfile`/Compose, carrera de cambio de fila en drawer, pruebas SQL reales en PostgreSQL 18 para `GET /orders` y `GET /board-notices`, evento `'edited'` vacío en `PATCH`, paridad de error fallback Google Maps en `/admin/empresa`, cierre `Escape`/externo en autocompletado de clientes y documentación de `--force-recreate osrm` tras reconstruir extractos).
  - **Rechazar mezclar modularización masiva en el mismo paquete de corrección:** Winston y Amelia coincidieron en diferir la división de [`MostradorPage.tsx`](../../../../apps/web/src/pages/MostradorPage.tsx) (`2,525` líneas) y [`orders-routes.ts`](../../../../apps/api/src/commercial/orders-routes.ts) (`1,306` líneas) para no combinar riesgo estructural con arreglos puntuales.

## Previous-retro follow-through

- No aplica: no existe documento de retrospectiva previo porque `E01` es la primera épica del repositorio.

## Action items

> **Nota:** En esta retrospectiva las acciones se **proponen** y quedan registradas; el usuario aprobó ejecutar el **Paquete B** en el ciclo de desarrollo inmediatamente después de cerrar este documento.

### Paquete B aprobado para ejecución inmediata post-retrospectiva (`dev` / `QA` / `infra`)

1. **[High · Owner: dev (`apps/web`)]** Corregir [`fetchOrdersList`](../../../../apps/web/src/pages/MostradorPage.tsx#L608-L652) (`ordersLoading` bloqueado al abortar con `silent: true`) y proteger [`handleSaveOrderChanges`](../../../../apps/web/src/pages/MostradorPage.tsx#L1173-L1213) / [`handleConfirmCancelModal`](../../../../apps/web/src/pages/MostradorPage.tsx#L1227-L1269) frente a cambio de fila en vuelo (`selectedOrderId`).
2. **[High · Owner: dev (`apps/api`)]** En [`POST /api/v1/orders/:id/cancel`](../../../../apps/api/src/commercial/orders-routes.ts#L1271-L1298), limpiar `joint_delivery_group_id` en el pedido sobreviviente si el grupo queda con un solo pedido activo no cancelado, y evitar emitir evento `'edited'` vacío (`changes: {}`) en `PATCH /api/v1/orders/:id` cuando ningún campo difiere del registro actual.
3. **[High · Owner: infra]** Declarar `ARG VITE_APP_TIMEZONE` y `ENV VITE_APP_TIMEZONE` en [`infra/proxy.Dockerfile`](../../../../infra/proxy.Dockerfile#L5-L12), pasarlo en `proxy.build.args` de [`infra/docker-compose.yml`](../../../../infra/docker-compose.yml#L99-L103), añadirlo a `.env.example` y documentar `docker compose up -d --force-recreate osrm` tras `osrm-build-extract.sh` en [`infra/README.md`](../../../../infra/README.md).
4. **[Medium · Owner: dev (`apps/web`)]** Añadir `MapErrorBoundary` + `onError`, limpieza ordenada de alertas (`errorMessage`/`okMessage`) y posición proporcional de pin en SVG fallback de [`AdminCompanyPage.tsx`](../../../../apps/web/src/pages/AdminCompanyPage.tsx#L122-L125); añadir cierre con `Escape`/clic externo al dropdown de clientes en [`MostradorPage.tsx`](../../../../apps/web/src/pages/MostradorPage.tsx#L1592-L1626).
5. **[Medium · Owner: QA (`apps/api`)]** Añadir a [`api.integration.test.ts`](../../../../apps/api/test/api.integration.test.ts#L1125-L1243) pruebas reales sobre PostgreSQL 18 para `GET /orders` (`q`, `status`, `date`, `cursor`), `GET /board-notices` (`cursor`, `since`) y limpieza de grupo conjunto huérfano al cancelar.

### Diferidos (`Defer`)

6. **[Defer · Owner: dev (`apps/web` & `apps/api`)]** Modularizar [`MostradorPage.tsx`](../../../../apps/web/src/pages/MostradorPage.tsx) (`2,525` líneas) y [`orders-routes.ts`](../../../../apps/api/src/commercial/orders-routes.ts) (`1,306` líneas) en subcomponentes/submódulos y extraer mapa fallback compartido con `AdminCompanyPage`, más preservar paginación tras refresco del drawer y actualizar `todayInTz`/`distributionCenter` en sesiones largas.
7. **[Defer · Owner: PO / UX]** Reconciliar `E01-UJ-1` en [`prd-epic-pedido-con-pin-verificado.md`](prd-epic-pedido-con-pin-verificado/prd-epic-pedido-con-pin-verificado.md#L56-L60) y sincronizar [`ux-system-geokontrol/EXPERIENCE.md`](../../ux-system-geokontrol/EXPERIENCE.md) con los deltas de `E01` (`.memlog.md`).

### Lecciones de proceso (para `AGENTS.md` / `E02`)

8. **[Owner: dev / workflow]** Recompilar `@geokontrol/core` (`pnpm --filter @geokontrol/core build`) tras cambiar esquemas en `packages/core` antes de ejecutar pruebas de `@geokontrol/api`.
9. **[Owner: PO / dev]** Establecer división explícita de módulos cuando múltiples historias sucesivas toquen `/mostrador` o `orders-routes` para evitar crecimiento monolítico entre sesiones aisladas.

## Decision records

1. **Aprobado y escrito — [`adr-patch-prevalidation-and-nullable-fields.md`](../../../../docs/decisions/adr-patch-prevalidation-and-nullable-fields.md)**
   - **Origen:** Plan de historia `1.4` ([`Design Notes`](tickets/story-correccion-de-captura-y-cancelacion-en-mostrador-o-solicitad-plan.md#L93)), commit `5ce655a41e75066e0c5700006fd86e445fc6bf5e`.
2. **Aprobado y escrito — [`adr-ephemeral-osrm-validation-preview.md`](../../../../docs/decisions/adr-ephemeral-osrm-validation-preview.md)**
   - **Origen:** Plan de historia `1.2` ([`Plan Change Log`](tickets/story-captura-de-pedido-con-pin-verificado-y-primer-eta-plan.md#L85)), commit `179856ad3e3d050eebd059deefb4bafe6628c218`.

*(Las decisiones `AD-15`..`AD-19` ya residen documentadas en [`arch-epic-pedido-con-pin-verificado.md`](arch-epic-pedido-con-pin-verificado/arch-epic-pedido-con-pin-verificado.md).)*

## Acceptance verdict

- **Veredicto confirmado por el usuario:** **`accepted-with-open-items`** (`criteria: declared`).
- **Base de evidencia:** Las 4 historias de `E01` (`1.1`..`1.4`) están en `status: built` (`pending_tickets = []`), `tickets.py trace` confirma cobertura 100 % (`22/22` requisitos `E01-REQ-01..22`, `4/4` invariantes `INV-11/12/13/15`, `OKR-1` mapeado), las pruebas automatizadas y compilación están en verde (`core 15/15`, `api 25/25` contra PostgreSQL 18, `web 21/21`, `vite build`) y el runtime Compose respondió sano. El usuario cerró la discusión en equipo aprobando ambos ADRs y ordenando ejecutar el Paquete B de remediación antes de iniciar `E02`.

## Open questions

- Ninguna pregunta abierta bloqueante; la modularización de `MostradorPage.tsx`/`orders-routes.ts` y la sincronización documental de `prd-epic`/`ux-system` quedan diferidas para antes o durante la extensión de pantallas en `E02`.
