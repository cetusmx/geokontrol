---
title: "E03: Entrega firmada — Epic PRD"
template: prd-epic
label: "Epic PRD"
version: 1.0.1
description: "One capability's requirements, with or without a parent PRD: journeys, EARS requirements, rules, measures."
not_for: "Work with several capabilities, which needs its outcomes and epic map first (`prd`); a hobby project, or an idea to try before committing (`prototype-plan`); a single story, which is a story ticket from Sofia (`bmad-agent-po`); a regulated or contracted baseline (`srs`)."
agents: [bmad-agent-pm]
facilitation_order: [context, invariants, journeys-and-flows, rules-edge-cases-and-failure-modes, requirements, instrumentation, seams, product-specifics, changes-to-the-parent, chunky-story-slice-map, open-questions]
guidance: C:/Users/rodro/Documents/workspace/Proyectos-Spec-Driven/BMAD/Geokontrol/.agents/skills/bmod-method/doc-templates/guidance-method.md
rubric: C:/Users/rodro/Documents/workspace/Proyectos-Spec-Driven/BMAD/Geokontrol/.agents/skills/bmod-method/doc-templates/rubric-planning.md
lint: uv run "{project-root}/_bmad/method/scripts/spec_lint.py" "{doc}"
status: final
created: "2026-12-25"
updated: "2026-12-26"
view: offer
mode: freeform
sources:
  - "_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/epic-entrega-firmada.md"
  - "_bmad-output/initiative-geokontrol/initiative-geokontrol.md"
  - "_bmad-output/initiative-geokontrol/prd-geokontrol/prd-geokontrol.md (UJ-1, UJ-1a, E03/CAP-3, KR-1.2, INV-1/2/8/11/13/14/15/16/19, OQ-6, orden de épicas y nota E08)"
  - "_bmad-output/initiative-geokontrol/arch-spine-geokontrol/arch-spine-geokontrol.md (AD-5, AD-8, AD-11, AD-14, AD-7, Contract Index y Stack)"
  - "_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo.md y contract.yaml (source telefono, phone_max_accuracy_m, normalizador único, AD-29..AD-39)"
  - "_bmad-output/initiative-geokontrol/tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion.md y contract.yaml (trips, trip_stops, trip_stop_orders, orders, crew, closeTrip)"
  - "_bmad-output/initiative-geokontrol/tickets/epic-planeado-contra-real/arch-epic-planeado-contra-real/contract.yaml (seam E03: occurredAt, channel campo/mostrador y evidence; E08-REQ-26)"
  - "_bmad-output/initiative-geokontrol/tickets/epic-pedido-con-pin-verificado/arch-epic-pedido-con-pin-verificado/arch-epic-pedido-con-pin-verificado.md y contract.yaml (AD-14, sesión y roles)"
  - "_bmad-output/initiative-geokontrol/tickets/epic-dispositivos/epic-dispositivos.md (referencia de alcance; E07 no se reabre)"
  - "_bmad-output/initiative-geokontrol/deferred-work.md (seams y diferidos de E03; E08-REQ-26)"
  - "_bmad-output/initiative-geokontrol/ux-system-geokontrol/ux-system-geokontrol.md, DESIGN.md y EXPERIENCE.md (base móvil y patrones de estado)"
  - "packages/telemetry/src/normalize.ts, packages/telemetry/src/traccar.ts, apps/api/src/auth/ y infra/migrations/ (estado del código al abrir E03)"
  - "Respuestas del dueño al refinamiento de E03 (2026-12-25)"
  - "_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/epic-entrega-firmada-retrospective.md (accepted-with-open-items, 2026-12-25)"
---

# E03: Entrega firmada — Epic PRD

## Table of Contents

- [Context](#context) — objetivo, `CAP-3`, `OKR-1 / KR-1.2`, decisiones cerradas el 2026-12-25, supuestos y fuera de alcance
- [Invariants](#invariants) — invariantes del padre que obligan esta épica
- [Journeys and flows](#journeys-and-flows) — cinco recorridos entre operador, cliente, supervisor y dueño
- [Rules, edge cases and failure modes](#rules-edge-cases-and-failure-modes) — dispositivo, firma, cola, GPS, mostrador, tripulación y roles
- [Requirements](#requirements) — 104 requisitos atómicos en sintaxis EARS
- [Instrumentation](#instrumentation) — medición de `KR-1.2`, contramétricas y datos para `E05`/`E08`
- [Seams](#seams) — costuras con `E02`, `E05`, `E08`, `E01`, `E07` y OSRM
- [Product specifics](#product-specifics) — no aplica
- [Changes to the parent](#changes-to-the-parent) — deltas propuestos al PRD de la iniciativa y a la espina
- [Chunky story slice map](#chunky-story-slice-map) — cinco historias propuestas y matriz de cobertura
- [Open questions](#open-questions) — once decisiones cerradas, compuertas y dependencias pendientes
- [Notes](#notes) — redacción reconciliada de `E03-REQ-87` y aceptación de la retrospectiva

## Context

- **Documento padre:** [PRD de la iniciativa](../../../prd-geokontrol/prd-geokontrol.md) · [Ticket de la épica](../epic-entrega-firmada.md) · [Espina de arquitectura](../../../arch-spine-geokontrol/arch-spine-geokontrol.md).
- **Objetivo de la épica:** el operador ejecuta la hoja de ruta del viaje publicado en `apps/mobile` (React Native + Expo, Android) sin señal ni datos móviles; captura por pedido la firma digital del cliente —trazo y nombre de quien recibe— con nota de faltantes opcional amarrada a la firma, deja firma y nota inmutables al guardar (`INV-16`), encola eventos y puntos GPS de respaldo con identidad UUIDv7 generada en el dispositivo (`INV-14`) y los sincroniza sin duplicar por el normalizador único de `E05` (`AD-8`). Cuando no hubo teléfono o el teléfono falló, el supervisor captura la entrega en mostrador con fotografía del documento firmado, marcada con canal y tipo de evidencia (`INV-8`), dentro de la ventana de reconciliación hasta el congelamiento del veredicto de `E05`.
- **Capacidad cubierta:** Ejecución de la entrega con firma y evidencia ([CAP-3](../../../prd-geokontrol/prd-geokontrol.md#capabilities-matrix)).
- **OKR que mueve:** [OKR-1 / KR-1.2](../../../prd-geokontrol/prd-geokontrol.md#okrs) — «Viajes con telemetría y eventos completos»: `Passable` 70 %, `Good` 90 %, `Excellent` 98 %, veredicto de continuidad al cierre, mensual. `E03` no redefine el veredicto de `E05` ni el umbral de `OQ-14`; aporta la completitud de los eventos de entrega y los puntos GPS de respaldo del teléfono que alimentan la cobertura cuando no hay localizador.
- **Invariantes vinculantes:** fuente declarada ([INV-1](../../../prd-geokontrol/prd-geokontrol.md#invariants)), hora por fuente ([INV-2](../../../prd-geokontrol/prd-geokontrol.md#invariants)), evidencia con canal ([INV-8](../../../prd-geokontrol/prd-geokontrol.md#invariants)), ruteo solo por el backend ([INV-11](../../../prd-geokontrol/prd-geokontrol.md#invariants)), ETA y alertas en el backend ([INV-13](../../../prd-geokontrol/prd-geokontrol.md#invariants)), cola offline ([INV-14](../../../prd-geokontrol/prd-geokontrol.md#invariants)), aislamiento por empresa ([INV-15](../../../prd-geokontrol/prd-geokontrol.md#invariants)), firma inmutable ([INV-16](../../../prd-geokontrol/prd-geokontrol.md#invariants)) y se corrige la persona, no la unidad ([INV-19](../../../prd-geokontrol/prd-geokontrol.md#invariants)). Como respaldo de telemetría respeta punto de telemetría inmutable (`INV-17`) y puntos atrasados sin ruido (`INV-6`); no toca la ruta planeada (`INV-10`).
- **Límites de la épica:** `E03` es captura de entrega con firma/evidencia y cola offline del operador en `apps/mobile`, más la captura en mostrador y la consulta de evidencia en `apps/web`. No duplica el normalizador ni escribe telemetría por su cuenta (`AD-8`, `E05`); no calcula ETA ni alertas ni llama a OSRM (`INV-13`, `INV-11`); no agrega cuenta, sesión ni perfil de operador (`AD-5`); no cambia el estado de los pedidos de `E01`/`E02`; no cambia contratos de `E01`/`E02`/`E05`/`E08` salvo la costura aditiva que el contrato requiera; no reabre la compuerta FMC130/`E08` ni el alcance de `E07`.

**Decisiones cerradas con el dueño el 2026-12-25 (para que John cierre `E03-OQ-01`..`E03-OQ-11`):**

1. **OQ-6 — corrección de tripulación de un viaje ya ocurrido:** solo el supervisor; se acepta sobre un viaje cerrado mientras el veredicto de continuidad de `E05` no esté congelado (`trip_verdicts.frozen_at IS NULL`, ventana de reconciliación de `E05`); motivo opcional; se registra `crew_corrected` con autor, hora y valores anteriores y nuevos de operador y ayudantes; la unidad no cambia ([INV-19](../../../prd-geokontrol/prd-geokontrol.md#invariants)); la evidencia de entrega no se reescribe y la identidad del operador se lee de la tripulación corregida vigente (`E03-REQ-94`..`E03-REQ-104`).
2. **Cierre de viaje por el operador:** no se agrega un tercer disparador de `closeTrip`. La app ofrece una acción de **cierre sugerido** que solo abre o mantiene `cierre_sugerido` cuando el viaje está `en_curso`, es el viaje publicado al dispositivo y la telemetría preferida de `E05` prueba que la unidad está dentro del corralón antes de la compuerta de regreso; la señal se encola sin conexión y nunca cierra el viaje ni escribe `close_source`, `closed_by` o `closed_at`. El cierre efectivo sigue siendo decisión del supervisor en `apps/web` según `E05` (`E03-REQ-67`..`E03-REQ-74`).
3. **Firma digital en campo:** trazo y nombre de quien recibe obligatorios; rol o parentesco y nota opcionales; nota de faltantes opcional amarrada a la firma; firma, nombre, rol/nota y nota de faltantes solo se corrigen mientras se captura y quedan inmutables al guardar (`INV-16`); si el cliente no firma, no se guarda evento de entrega (`E03-REQ-22`..`E03-REQ-45`).
4. **Evidencia en mostrador (`UJ-1a`):** aplica cuando el operador no llevó teléfono o el teléfono falló, se apagó, quedó sin batería o impidió la firma en campo; captura solo el supervisor en `apps/web`; foto obligatoria del documento firmado; canal `mostrador` y tipo de evidencia `foto_documento`; se permite con el viaje `en_curso` o `cerrado` hasta que el veredicto de `E05` se congele; dueño y supervisor la consultan en solo lectura, incluida la imagen (`E03-REQ-75`..`E03-REQ-93`).
5. **Puntos GPS de respaldo del teléfono:** la app captura solo mientras el viaje está `en_curso`; captura siempre como respaldo aunque la unidad tenga localizador; usa la cadencia ya cerrada por `E05` (60 s en movimiento y 300 s detenido), registra precisión y fix, y el normalizador marca inválido el punto con precisión mayor a 100 m; nunca define presencia frente al localizador ([AD-31](../../../arch-spine-geokontrol/arch-spine-geokontrol.md), `E03-REQ-56`..`E03-REQ-66`); sin ETA, alertas ni OSRM en el dispositivo (`INV-11`, `INV-13`).
6. **Cola offline y sincronización:** encola puntos GPS, eventos de entrega (firma, nombre, rol/nota, nota de faltantes) y la señal de cierre sugerido, cada uno con UUIDv7 generado en el dispositivo; sin señal conserva todo local y muestra estado y contador; al recuperar conectividad reintenta automáticamente y ofrece reintento manual; los reintentos no duplican; el operador ve el estado por elemento y `apps/web` solo muestra lo sincronizado con la última sincronización del teléfono; nada se descarta automáticamente en silencio (`INV-14`, `E03-REQ-46`..`E03-REQ-55`, `E03-REQ-17`, `E03-REQ-18`).
7. **Autenticación por dispositivo (`AD-5`):** el supervisor da de alta el teléfono desde `apps/web` con un código/QR temporal de un solo uso y la app lo canjea por una credencial propia del dispositivo; la revocación es inmediata desde `apps/web`; un teléfono prestado o cambiado se revoca y se re-vincula; la identidad del operador sale siempre del viaje asignado y de su corrección, nunca de la sesión o de la credencial; no hay cuenta ni sesión de operador; la credencial no expira sola; la cola pendiente se conserva al revocar y puede sincronizarse al re-vincular para viajes de la misma unidad o descartarse explícitamente por el supervisor (`E03-REQ-02`..`E03-REQ-16`).
8. **Hoja de ruta en la app:** el código de emparejamiento se emite para un viaje publicado concreto (asignado o `en_curso`) desde el despacho o Dispositivos; el teléfono que lo canjea muestra la hoja de ruta de ese viaje; para otro viaje se vuelve a publicar o emparejar según contrate la arquitectura (`E03-REQ-07`, `E03-REQ-08`, `E03-REQ-19`..`E03-REQ-21`).
9. **Pedidos, paradas y evidencia para `E08`:** un evento de entrega por pedido con `occurredAt`, canal (`campo` o `mostrador`), tipo de evidencia y referencia; una firma de parada puede respaldar varios pedidos, pero cada pedido conserva su evento; los pedidos no entregados y las entregas parciales no reciben evento para los pedidos no entregados; los pedidos cancelados o reprogramados los resuelve su épica; los eventos son de solo adición; `E03` no cambia el estado de los pedidos de `E01`/`E02`; `E08` lee hora, canal y evidencia como dato opcional y la ausencia de evento no marca incompleto el detalle por pedido (`E03-REQ-32`..`E03-REQ-45`, `E03-REQ-93`).
10. **Roles web de `E03`:** el supervisor captura en mostrador, empareja y revoca teléfonos y corrige tripulación; el supervisor y el dueño consultan la evidencia en solo lectura, incluidas firma y foto; vendedor y administrador son rechazados; el operador usa solo la app por dispositivo, sin rol web (`E03-REQ-06`, `E03-REQ-75`, `E03-REQ-86`..`E03-REQ-91`, `E03-REQ-95`).
11. **Plataforma y distribución de la app:** React Native con Expo vigente al abrir `E03`, Android, distribución interna mediante APK/EAS build o sideload controlado por la empresa, con actualización dirigida por supervisor/administrador; las versiones exactas de React Native y Expo las fija el arquitecto al abrir la épica (`E03-REQ-01`).

**Supuestos de trabajo:**

- `E02` es dueño de `trips`, `trip_stops`, `trip_stop_orders`, `orders`, `trip_planned_routes` y de la tripulación; `E03` lee el viaje publicado con autenticación por dispositivo y no recalcula ni modifica paradas, pedidos, ruta, horas ni veredicto. La corrección de tripulación de un viaje cerrado es una extensión aditiva del contrato de `E02` sobre el mismo evento `crew_corrected` y la misma regla de unidad inmutable (`AD-28`, `INV-19`).
- `E05` es dueño del normalizador compartido (`packages/telemetry`), de `telemetry_points`, de las geocercas, alertas, cierre y veredicto de continuidad. El endpoint de sincronización de `E03` llama a `normalizeAndStore` con `source = 'telefono'`, la unidad resuelta por el viaje autorizado y el identificador de dispositivo como identidad de la llave de contenido; no existe un segundo camino de escritura (`AD-8`, `AD-29`). El normalizador actual ya aplica `PHONE_MAX_ACCURACY_M = 100` y la inclusión de `source` en la llave de contenido.
- La hora del punto del teléfono se corrige contra el servidor al sincronizar (`INV-2`); el evento de entrega conserva la hora de captura del dispositivo (`occurredAt`) y el servidor registra su hora de recepción. La arquitectura fija el mecanismo de corrección de reloj y la tolerancia.
- El viaje publicado se entrega al teléfono emparejado para un viaje concreto; la app conserva la hoja de ruta descargada para consulta sin conexión y captura los eventos y puntos aunque no haya cobertura, hasta sincronizarlos.
- Un evento de campo capturado y guardado en el dispositivo se sincroniza cuando haya conexión, aunque el viaje ya esté cerrado o el veredicto se haya congelado; el evento no se reescribe y el resumen de `E08` ya congelado no se modifica por su llegada. La ventana hasta el congelamiento rige la captura en mostrador.
- El dispositivo conoce el viaje y la unidad por el viaje publicado y la credencial de dispositivo; la identidad del operador y los ayudantes sale del viaje y de la corrección registrada, nunca de la credencial del teléfono (`AD-5`).
- Las fotografías del documento firmado siguen el patrón de evidencia de `E04`/`E07`: almacenamiento en PostgreSQL servido por API autenticada, nunca URL pública; formato, límite de tamaño y compresión los fija la arquitectura.
- Los límites técnicos de almacenamiento y compresión de la cola local los fija la arquitectura; producto exige que nada se descarte en silencio y que la app avise al operador antes de agotar el espacio.
- Los instantes se guardan en UTC; fechas de presentación y ventanas operativas usan `America/Mexico_City`. La compuerta de regreso y el congelamiento del veredicto conservan las reglas de `E05` (`close_gate`, `verdict_reconciliation_hours`, 72 h por defecto), sin cambiarlas.

**Fuera de alcance de esta épica:**

- Cuenta, sesión, perfil o permisos de `Usuario` para el operador en la app o en la web (`AD-5`); tampoco se agrega un quinto rol web.
- Un segundo normalizador, ingesta o búfer de telemetría, o escritura de telemetría desde la app (`AD-8`, `INV-17`).
- Cálculo de ETA, detección de demoras, evaluaciones de corredor/corralón, alertas o llamadas a OSRM en el dispositivo o desde la pantalla de entrega (`INV-11`, `INV-13`); `E05` conserva esas reglas.
- Cambiar el estado de `Pedido` o gestionar cancelaciones, reprogramaciones, devoluciones o incidencias: `E03` solo registra eventos de entrega; los estados y la reorganización del viaje son de `E01`/`E02`.
- Cerrar el viaje desde la app o agregar un tercer disparador de `closeTrip`; solo se registra la señal de `cierre_sugerido` y el cierre efectivo sigue en `E05`/supervisor.
- Modificar la ruta planeada, las paradas, las horas del viaje, el veredicto de continuidad, el umbral de `KR-1.2` o las reglas de congelamiento de `E05`.
- Reabrir la compuerta FMC130/`E08`, la captura del fixture de `E07`, el registro automático en Traccar o el alcance de `E07`; los localizadores siguen siendo de `E07`.
- Captura de combustible, comparación planeado contra real o comparación histórica: son de `E04`, `E08` y `E06`.

**Punto de partida en el código:** `apps/mobile` no existe todavía. El monorepo tiene `apps/api`, `apps/web`, `apps/worker`, `packages/core`, `packages/telemetry`, `packages/fuel` y `packages/analysis`. Existen viajes, paradas, pedidos y ruta planeada de `E02`, con `PATCH /api/v1/dispatch/trips/:id/crew` permitido solo en `asignado`/`en_curso` y con `TRIP_UNIT_IMMUTABLE` si cambia la unidad; existe el normalizador `normalizeAndStore` de `E05` con `source = 'telefono'`, `PHONE_MAX_ACCURACY_M = 100` y llave de contenido que incluye `source` e identidad, pero no existe endpoint de sincronización del teléfono ni autenticación de dispositivos móviles; existe sesión web opaca con roles `vendedor`, `supervisor`, `dueño` y `administrador` (`AD-14`); existe `trip_verdicts` con `frozen_at` y la alerta `cierre_sugerido` de `E05`; no existen eventos de entrega, firma, fotografía de documento, dispositivos móviles emparejados ni cola offline. El contrato de `E08` reserva `orders[].deliveryEvent` con `occurredAt`, `channel` (`campo`/`mostrador`) y `evidence`, y difiere la ruta positiva de `E08-REQ-26` hasta que exista el contrato de `E03`.

## Invariants

Esta épica no agrega invariantes locales. Rigen, sin reescritura, la [fuente declarada (INV-1)](../../../prd-geokontrol/prd-geokontrol.md#invariants), la [hora por fuente (INV-2)](../../../prd-geokontrol/prd-geokontrol.md#invariants), la [evidencia con canal (INV-8)](../../../prd-geokontrol/prd-geokontrol.md#invariants), el [ruteo solo por el backend (INV-11)](../../../prd-geokontrol/prd-geokontrol.md#invariants), [ETA y alertas en el backend (INV-13)](../../../prd-geokontrol/prd-geokontrol.md#invariants), la [cola offline (INV-14)](../../../prd-geokontrol/prd-geokontrol.md#invariants), el [aislamiento por empresa (INV-15)](../../../prd-geokontrol/prd-geokontrol.md#invariants), la [firma inmutable (INV-16)](../../../prd-geokontrol/prd-geokontrol.md#invariants) y [se corrige la persona, no la unidad (INV-19)](../../../prd-geokontrol/prd-geokontrol.md#invariants). También respeta el punto de telemetría inmutable (`INV-17`), los puntos atrasados sin ruido (`INV-6`) y la ruta planeada intacta (`INV-10`). El texto de cada invariante vive en el PRD de la iniciativa y cada requisito que lo toca lo cita.

## Journeys and flows

### E03-UJ-1 — El operador entrega en campo sin cobertura y el cliente firma

- **Protagonista:** `operador` en `apps/mobile` (React Native + Expo, Android) y el cliente final que firma en el dispositivo; el `supervisor` solo interviene si falta el teléfono o falla.
- **Inicio:** el supervisor publicó el viaje al teléfono con un código de emparejamiento; la unidad salió y el operador ya no tiene señal ni datos móviles.
- **Recorrido:**
  1. El operador inicia sesión en el dispositivo: canjea el código temporal del viaje publicado por la credencial del teléfono; no existe cuenta de operador y su identidad sale del viaje asignado (`E03-REQ-01`..`E03-REQ-08`).
  2. **Sin conexión** abre la hoja de ruta descargada del viaje con paradas en secuencia, pedidos, folios y datos de entrega; la app muestra el estado de la conexión y cuántos elementos hay en cola (`E03-REQ-19`, `E03-REQ-20`, `E03-REQ-48`).
  3. En cada parada captura por pedido la entrega: el cliente firma con trazo, se escribe el nombre de quien recibe, se puede anotar rol o parentesco y, si falta mercancía, una nota de faltantes opcional amarrada a la firma. Antes de guardar puede corregir el trazo o la nota; al guardar, firma y nota quedan inmutables (`E03-REQ-22`..`E03-REQ-33`, `E03-REQ-38`..`E03-REQ-45`).
  4. Si un pedido no se entrega o la entrega es parcial, no captura evento para los pedidos no entregados; los pedidos de la parada que sí se entregan conservan su evento propio. `E03` no cambia el estado del pedido (`E03-REQ-34`..`E03-REQ-37`).
  5. **Momento de valor sin señal:** el evento queda guardado en la cola local con su UUIDv7, visible como pendiente, y la app sigue capturando puntos GPS de respaldo mientras el viaje esté `en_curso` sin calcular ETA, alertas ni rutas (`E03-REQ-46`..`E03-REQ-52`, `E03-REQ-56`..`E03-REQ-66`).
  6. Al recuperar wifi o datos, la app sincroniza automáticamente o por reintento manual; los puntos pasan por el normalizador único de `E05` con fuente `telefono` y los eventos se deduplican por UUIDv7; nada se duplica ni se borra en silencio (`E03-REQ-47`, `E03-REQ-49`..`E03-REQ-63`).
- **Resolución:** la entrega hecha sin conexión aparece completa en `apps/web`, con su firma, nota, canal `campo` y tipo de evidencia `firma`, al sincronizar; el operador ve cada elemento sincronizado (`E03-REQ-30`, `E03-REQ-40`, `E03-REQ-52`, `E03-REQ-54`).

### E03-UJ-2 — El supervisor captura la entrega en mostrador cuando no hubo teléfono o el teléfono falló (`UJ-1a`)

- **Protagonista:** `supervisor` en `apps/web`; el `dueño` consulta después en solo lectura.
- **Inicio:** el viaje salió con localizador pero el operador no llevó teléfono, o el teléfono falló, se apagó, quedó sin batería o impidió la firma en campo; al regreso hay un documento firmado por el cliente.
- **Recorrido:**
  1. El supervisor abre el viaje `en_curso` o `cerrado` mientras el veredicto de `E05` no esté congelado y elige los pedidos entregados que respalda el documento (`E03-REQ-75`, `E03-REQ-80`, `E03-REQ-81`).
  2. Adjunta la fotografía obligatoria del documento firmado y guarda el evento de cada pedido cubierto con canal `mostrador` y tipo de evidencia `foto_documento`; la misma foto ya guardada respalda únicamente los pedidos cubiertos de esa captura `POST /api/v1/deliveries/counter` y reutilizarla en otra captura se rechaza con `DELIVERY_PHOTO_ALREADY_USED`; el sistema guarda su autor de sesión y la hora de captura (`E03-REQ-76`..`E03-REQ-80`, `E03-REQ-83`, `E03-REQ-84`).
  3. Si intenta capturar con el viaje `asignado`, `cancelado` o con el veredicto ya congelado, el sistema rechaza la captura con un error explícito (`E03-REQ-82`).
  4. **Momento de valor:** el evento queda inmutable y marcado como de mostrador; la entrega del viaje queda respaldada sin haber tenido teléfono en campo (`E03-REQ-78`..`E03-REQ-80`, `E03-REQ-85`).
- **Resolución:** la evidencia de mostrador aparece consultable por supervisor y dueño en solo lectura, con la fotografía del documento y los campos de recepción como estado nulo con «No capturado por separado · ver documento firmado»; vendedor y administrador no acceden (`E03-REQ-86`..`E03-REQ-92`).

### E03-UJ-3 — El dueño o el supervisor consulta la evidencia de una entrega

- **Protagonista:** `dueño` o `supervisor` en `apps/web`, en solo lectura; el `dueño` no tiene acciones de escritura.
- **Inicio:** quiere comprobar cómo se entregó un pedido de un viaje pasado o reciente.
- **Recorrido:**
  1. Abre la evidencia del pedido o del viaje y ve canal (`campo` o `mostrador`), tipo de evidencia, hora de captura, autor cuando es mostrador, nombre de quien recibe, rol o parentesco, nota y nota de faltantes; en mostrador, los campos de recepción se muestran como estado nulo con «No capturado por separado · ver documento firmado» (`E03-REQ-86`, `E03-REQ-87`).
  2. Si el evento es de campo, ve la imagen de la firma; si es de mostrador, ve la fotografía del documento firmado. No hay botones de editar ni borrar (`E03-REQ-30`, `E03-REQ-31`, `E03-REQ-85`, `E03-REQ-88`, `E03-REQ-89`).
  3. Si entra con rol `vendedor` o `administrador`, el sistema rechaza el acceso (`E03-REQ-90`).
- **Resolución:** el dueño puede auditar la evidencia sin llamar al operador; el supervisor conserva la captura y la consulta; el operador no tiene vista web.

### E03-UJ-4 — El supervisor corrige la tripulación de un viaje ya ocurrido antes de congelar el veredicto (`OQ-6`)

- **Protagonista:** `supervisor` en `apps/web`; el `dueño` solo consulta.
- **Inicio:** el viaje ya se cerró, pero la asignación de operador o ayudantes quedó mal capturada y el veredicto de `E05` sigue en la ventana de reconciliación sin congelar.
- **Recorrido:**
  1. Abre el viaje cerrado con veredicto no congelado y corrige operador o ayudantes; el sistema exige que la unidad no cambie (`INV-19`, `E03-REQ-94`..`E03-REQ-96`).
  2. Guarda la corrección con autor, hora, valores anteriores y nuevos y motivo opcional; el historial es de solo adición (`E03-REQ-99`, `E03-REQ-102`).
  3. **Momento de valor:** los eventos de entrega ya capturados no se reescriben y la identidad del operador de esos eventos se lee de la tripulación corregida vigente (`E03-REQ-100`, `E03-REQ-101`).
  4. Si el viaje está `cancelado` o el veredicto ya se congeló, el sistema rechaza la corrección (`E03-REQ-97`, `E03-REQ-98`).
- **Resolución:** el viaje conserva su unidad, paradas, pedidos, ruta, horas y veredicto; la persona queda corregida con trazabilidad (`E03-REQ-103`, `E03-REQ-104`).

### E03-UJ-5 — El operador señala el regreso al corralón para cierre sugerido

- **Protagonista:** `operador` en `apps/mobile`; el `supervisor` confirma el cierre en `apps/web`.
- **Inicio:** el viaje de la unidad está `en_curso` y la unidad ya regresó al corralón antes de la compuerta de regreso de `E05`, quizá sin señal.
- **Recorrido:**
  1. El operador usa la acción de señalar regreso al corralón; la app encola la señal con UUIDv7 y hora de captura si no hay conexión (`E03-REQ-67`, `E03-REQ-73`).
  2. Al sincronizar o en línea, el sistema acepta la señal solo si el viaje está `en_curso`, corresponde al viaje publicado al dispositivo y la telemetría preferida de `E05` prueba que la unidad está dentro del corralón; el toque no sustituye la prueba (`E03-REQ-68`, `E03-REQ-69`).
  3. Si es antes de la compuerta, el sistema abre o mantiene la alerta `cierre_sugerido` del viaje con hora y dispositivo, sin cerrar el viaje ni escribir `close_source`, `closed_by` o `closed_at` (`E03-REQ-70`, `E03-REQ-71`).
  4. Si es en o después de la compuerta, no abre `cierre_sugerido` y deja el cierre en el camino de `E05`; el supervisor confirma el cierre efectivo en `apps/web` (`E03-REQ-72`, `E03-REQ-74`).
- **Resolución:** el operador puede avisar el regreso sin convertirse en autor del cierre ni en usuario del sistema; el supervisor conserva la decisión de cierre.

```mermaid
flowchart TD
  A["Supervisor publica viaje y genera código QR temporal"] --> B["Operador canjea código en la app: credencial de dispositivo"]
  B --> C["App descarga hoja de ruta del viaje publicado"]
  C --> D{"¿Hay conexión?"}
  D -->|"Sí"| E["Captura directa: evento y puntos"]
  D -->|"No"| F["Cola local con UUIDv7: eventos, puntos y señal de regreso"]
  E --> G["Firma + nombre receptor + nota faltantes opcional (editable solo mientras se captura)"]
  F --> G
  G --> H["Al guardar: firma y evento inmutables (INV-16)"]
  H --> I["Sincronización automática o manual al recuperar conectividad"]
  I --> J["Eventos deduplicados por UUIDv7; puntos por normalizador único E05 (AD-8)"]
  J --> K["Web: evidencia campo o mostrador, canal y tipo (INV-8)"]
  L["Sin teléfono o teléfono fallido"] --> M["Supervisor captura mostrador con foto del documento hasta congelar veredicto"]
  M --> K
```

## Rules, edge cases and failure modes

| Caso | Comportamiento del producto |
|---|---|
| Código de emparejamiento inválido, usado o expirado | El canje se rechaza y no se emite credencial (`E03-REQ-09`). |
| Teléfono prestado o cambiado | El supervisor revoca el teléfono y emite un código nuevo; la identidad del operador nunca pasa del teléfono anterior y la re-vinculación no transfiere sesión (`AD-5`, `E03-REQ-12`). |
| Dispositivo revocado | Toda lectura y sincronización se rechaza al instante; la cola local se conserva y no se borra (`E03-REQ-10`, `E03-REQ-11`, `E03-REQ-14`). |
| Cola pendiente tras re-vincular | La cola que corresponde a viajes de la misma unidad puede sincronizarse con la nueva credencial; el resto se conserva para re-vinculación o descarte explícito del supervisor con autor, hora y cantidad (`E03-REQ-15`, `E03-REQ-16`). |
| Cola con elementos viejos o espacio lleno | Nada se descarta automáticamente en silencio; los límites técnicos de almacenamiento y compresión los fija la arquitectura y la app avisa al operador antes de agotar el espacio (`E03-REQ-17`, `E03-REQ-18`). |
| Hoja de ruta sin conexión | La app usa la hoja descargada del viaje publicado al emparejar; no muestra viajes ajenos al código vigente (`E03-REQ-19`..`E03-REQ-21`). |
| Cliente se niega a firmar | No se guarda evento de entrega para ese pedido; `E03` no cambia el estado del pedido ni inventa un estado de devolución (`E03-REQ-28`, `E03-REQ-37`). |
| Firma o nota de faltantes mientras se captura | El operador o el cliente pueden borrar o corregir trazo, nombre, rol/nota y nota de faltantes antes de guardar; al guardar todo queda inmutable y no hay edición ni borrado posterior (`INV-16`, `E03-REQ-29`..`E03-REQ-31`). |
| Nota de faltantes | Es opcional y queda amarrada a la firma del evento; no existe nota de faltantes sin evento de entrega (`E03-REQ-26`, `E03-REQ-27`). |
| Varios pedidos en una parada | Una firma puede respaldar los eventos de varios pedidos entregados de la parada, pero cada pedido conserva su propio evento (`E03-REQ-32`, `E03-REQ-33`). |
| Entrega parcial o pedido no entregado | Solo los pedidos entregados reciben evento; los no entregados no reciben evento y conservan su estado de `E01`/`E02` (`E03-REQ-34`, `E03-REQ-35`, `E03-REQ-37`). |
| Pedido cancelado o fuera de la parada | El sistema rechaza el evento de entrega (`E03-REQ-36`). |
| Segundo evento para un pedido | Un pedido admite un solo evento de entrega; un segundo evento distinto se rechaza; un reintento con el mismo UUIDv7 responde éxito sin duplicar (`E03-REQ-41`, `E03-REQ-42`). |
| Firma y nota al guardar | El evento es de solo adición; ningún rol puede editarlo ni borrarlo (`INV-16`, `E03-REQ-30`, `E03-REQ-31`, `E03-REQ-85`). |
| Evento de campo sincronizado tarde | Se acepta al sincronizar con su UUIDv7 y hora de captura aunque el viaje ya esté cerrado o el veredicto congelado; no modifica un resumen de `E08` ya congelado (`E03-REQ-30`, `E03-REQ-31`, `E03-REQ-38`). |
| Sin señal en campo | La app conserva eventos, puntos y señal de regreso en cola local con UUIDv7, sigue operando y muestra «Sin señal» con contador de pendientes (`INV-14`, `E03-REQ-46`..`E03-REQ-48`). |
| Reintento de sincronización | Automático al recuperar conectividad y manual a petición; eventos deduplicados por UUIDv7 y puntos por la llave del normalizador; nunca duplica (`INV-14`, `E03-REQ-49`..`E03-REQ-51`). |
| Error permanente de un elemento | Queda visible como error con motivo, se conserva en cola y no se descarta en silencio (`E03-REQ-53`, `E03-REQ-17`). |
| Qué ve cada rol de la sincronización | El operador ve estado por elemento y contador de pendientes; `apps/web` solo muestra lo sincronizado y la última sincronización del teléfono (`E03-REQ-52`, `E03-REQ-54`, `E03-REQ-55`). |
| Captura GPS fuera de viaje | La app solo captura posición mientras el viaje está `en_curso`; fuera de ese estado no captura (`E03-REQ-56`). |
| Localizador y teléfono a la vez | La app sigue capturando como respaldo; el normalizador guarda ambos y prefiere el localizador cuando coinciden a menos de 90 s y 50 m; el teléfono nunca define presencia (`AD-31`, `E03-REQ-57`, `E03-REQ-64`). |
| Precisión o fix del teléfono | La app registra precisión y marca de fix; el normalizador guarda con `valid = false` el punto con precisión mayor a 100 m y no lo usa para posición viva ni geocercas (`E03-REQ-59`, `E03-REQ-63`). |
| Reloj del teléfono | El punto se fecha con la hora del teléfono corregida contra el servidor (`INV-2`, `E03-REQ-62`). |
| Permisos de ubicación | Si faltan, la app muestra aviso con acceso a ajustes y el estado de GPS queda visible para el operador (`E03-REQ-66`). |
| La app intenta calcular ETA, alertas o rutas | Prohibido en el dispositivo; el cálculo vive en el backend de `E05` y la app no consulta OSRM (`INV-11`, `INV-13`, `E03-REQ-65`). |
| Cierre sugerido antes de la compuerta | Solo si el viaje está `en_curso`, es el viaje publicado y la telemetría preferida prueba corralón; abre o mantiene `cierre_sugerido` y no cierra el viaje (`E03-REQ-67`..`E03-REQ-71`). |
| Cierre sugerido en o después de la compuerta | No abre `cierre_sugerido`; el cierre sigue el camino automático o manual de `E05` (`E03-REQ-72`). |
| Cierre sugerido sin señal | Se encola con UUIDv7 y hora; al sincronizar se evalúa contra la telemetría; el cierre efectivo es del supervisor (`E03-REQ-73`, `E03-REQ-74`). |
| Mostrador sin contingencia o fuera de plazo | Solo se permite cuando faltó teléfono o falló en campo, con viaje `en_curso` o `cerrado` y veredicto no congelado; se rechaza en viaje `asignado`, `cancelado`, veredicto congelado o con foto faltante (`E03-REQ-76`, `E03-REQ-81`, `E03-REQ-82`). |
| Evidencia de mostrador | Exige foto del documento firmado; canal `mostrador`, tipo `foto_documento` y un evento por pedido cubierto; la misma foto ya guardada respalda los pedidos cubiertos de la misma captura `POST /api/v1/deliveries/counter` y reutilizarla en otra captura se rechaza con `409 DELIVERY_PHOTO_ALREADY_USED` (`INV-8`, `E03-REQ-77`..`E03-REQ-80`). |
| Evidencia de mostrador en consulta | Los campos de recepción (nombre de quien recibe, rol o parentesco, nota y faltantes) no se capturan por separado y quedan nulos; la consulta los muestra como estado nulo con «No capturado por separado · ver documento firmado» y remite al documento firmado (`E03-REQ-87`). |
| Autor y hora en mostrador | Autor: supervisor de la sesión web; hora: hora de captura del servidor; no se acepta fecha retroactiva (`E03-REQ-83`, `E03-REQ-84`). |
| Consulta de evidencia por rol | Supervisor y dueño en solo lectura, incluida firma y foto; vendedor y administrador rechazados; dueño sin acciones de escritura; captura de mostrador solo supervisor (`AD-14`, `E03-REQ-86`..`E03-REQ-91`). |
| Corrección de tripulación de viaje cerrado | Solo supervisor, solo con veredicto no congelado y unidad sin cambio; guarda autor, hora, valores anteriores y nuevos y motivo opcional; rechaza viaje cancelado o veredicto congelado (`INV-19`, `E03-REQ-94`..`E03-REQ-99`). |
| Efecto de la corrección de tripulación | La evidencia y los eventos de entrega no se reescriben; la identidad del operador se resuelve de la tripulación corregida vigente; no cambian paradas, pedidos, ruta, horas ni veredicto (`E03-REQ-100`..`E03-REQ-103`). |
| Evidencia de `E03` para `E08` | `E08` lee por pedido `occurredAt`, canal y evidencia como dato opcional; sin evento de `E03` el detalle por pedido de `E08` sigue válido con el arribo de `E05` (`E03-REQ-44`, `E03-REQ-45`, `E03-REQ-93`). |
| Empresa | Cada consulta y cada credencial quedan limitadas a la empresa desplegada por `AD-1` (`INV-15`, `E03-REQ-92`). |

```mermaid
stateDiagram-v2
  [*] --> borrador_captura : Operador abre la parada
  borrador_captura --> borrador_captura : Edita trazo, nombre, rol/nota o nota de faltantes
  borrador_captura --> guardado_local : Guarda en la app (inmutable en el dispositivo)
  guardado_local --> pendiente_sync : Sin conexión (UUIDv7 en cola)
  guardado_local --> sincronizado : Con conexión
  pendiente_sync --> sincronizado : Reintento automático o manual sin duplicar
  pendiente_sync --> error_sync : Fallo permanente visible, se conserva
  error_sync --> pendiente_sync : Reintento
  [*] --> mostrador_captura : Supervisor captura sin teléfono o con teléfono fallido
  mostrador_captura --> mostrador_captura : Adjunta foto del documento (antes de guardar)
  mostrador_captura --> sincronizado : Guarda evento por pedido hasta congelar veredicto
  sincronizado --> [*] : Solo lectura e inmutable (INV-16)
```

## Requirements

### Dispositivo, emparejamiento y hoja de ruta

- **E03-REQ-01 — App móvil del operador:** El sistema shall ofrecer la app del operador en `apps/mobile` con React Native, Expo vigente al abrir `E03` y APK interno Android o sideload controlado.
- **E03-REQ-02 — Autenticación por dispositivo:** La app shall autenticarse con una credencial propia del dispositivo, sin crear ni usar sesión de Usuario para el operador (`AD-5`).
- **E03-REQ-03 — Sin cuenta de operador:** El sistema shall no crear cuenta, perfil, contraseña ni rol web para el operador (`AD-5`).
- **E03-REQ-04 — Identidad desde el viaje:** El sistema shall derivar la identidad del operador del Evento de entrega desde el Viaje y su corrección registrada, nunca de la credencial (`AD-5`).
- **E03-REQ-05 — Permisos acotados de la credencial:** El sistema shall limitar la credencial del dispositivo a la hoja de ruta publicada y la sincronización del Viaje autorizado, sin permisos web.
- **E03-REQ-06 — Emparejamiento por el supervisor:** El sistema shall permitir al supervisor emparejar un teléfono desde `apps/web` mediante un código temporal de un solo uso presentado como QR o texto.
- **E03-REQ-07 — Código por viaje publicado:** El sistema shall emitir el código de emparejamiento asociado a un Viaje publicado concreto (`asignado` o `en_curso`).
- **E03-REQ-08 — Canje por credencial del dispositivo:** WHEN la app canjea un código válido, el sistema shall emitir credencial del dispositivo, invalidar el código y publicar la hoja de ruta del Viaje.
- **E03-REQ-09 — Rechazo de código inválido:** IF el código es inválido, ya fue usado o expiró, THEN el sistema shall rechazar el canje sin emitir credencial.
- **E03-REQ-10 — Revocación inmediata:** El sistema shall permitir al supervisor revocar un teléfono desde `apps/web` con corte inmediato de su acceso.
- **E03-REQ-11 — Rechazo de dispositivo revocado:** IF un dispositivo está revocado, THEN el sistema shall rechazar toda lectura y toda sincronización con respuesta de no autorizado.
- **E03-REQ-12 — Teléfono prestado o cambiado:** WHEN el supervisor revoca un teléfono prestado o cambiado y emite un código nuevo, el sistema shall re-vincularlo sin transferir identidad ni crear sesión.
- **E03-REQ-13 — Vigencia de la credencial:** El sistema shall mantener vigente la credencial del dispositivo hasta su revocación o re-vinculación, sin expiración automática.
- **E03-REQ-14 — Cola retenida al revocar:** IF el dispositivo se revoca con cola offline pendiente, THEN el sistema shall conservar los elementos locales del teléfono sin borrarlos.
- **E03-REQ-15 — Sincronización tras re-vincular:** WHEN el dispositivo se re-vincula con un código válido, el sistema shall sincronizar la cola de Viajes de la misma unidad y conservar el resto.
- **E03-REQ-16 — Descarte explícito de pendientes:** El sistema shall exigir al supervisor el descarte explícito de pendientes no sincronizables y registrar autor, hora y cantidad.
- **E03-REQ-17 — Prohibición de descarte silencioso:** El sistema shall no descartar automáticamente en silencio ningún evento, punto o señal pendiente de la cola local.
- **E03-REQ-18 — Conservación y aviso de almacenamiento:** La app shall conservar los pendientes hasta sincronizar o descartarlos explícitamente, y avisar al operador antes de agotar el espacio local.
- **E03-REQ-19 — Contenido de la hoja de ruta:** La app shall mostrar la hoja de ruta del Viaje con las paradas en secuencia, sus Pedidos, folios del ERP y datos de entrega.
- **E03-REQ-20 — Hoja de ruta sin conexión:** WHEN el Viaje se publica al dispositivo, la app shall descargar la hoja de ruta para mostrarla aunque no haya conexión.
- **E03-REQ-21 — Límite al viaje autorizado:** La app shall mostrar únicamente la hoja de ruta del Viaje autorizado por el código vigente.

### Firma en campo, nota de faltantes y evento de entrega

- **E03-REQ-22 — Captura por pedido:** La app shall permitir al operador capturar la entrega de cada Pedido de la parada.
- **E03-REQ-23 — Trazo de firma obligatorio:** La app shall exigir un trazo de firma del cliente para guardar el Evento de entrega.
- **E03-REQ-24 — Nombre de quien recibe obligatorio:** La app shall exigir el nombre de quien recibe la entrega para guardar el Evento de entrega.
- **E03-REQ-25 — Rol o parentesco opcional:** La app shall permitir capturar el rol o parentesco de quien recibe y una nota opcional de recepción.
- **E03-REQ-26 — Nota de faltantes opcional:** La app shall permitir agregar una nota de faltantes opcional al Evento de entrega.
- **E03-REQ-27 — Nota amarrada a la firma:** El sistema shall guardar la nota de faltantes amarrada a la firma del Evento de entrega, sin admitir nota sin evento.
- **E03-REQ-28 — Sin firma no se guarda evento:** IF el cliente no firma, THEN la app shall no guardar el Evento de entrega del Pedido.
- **E03-REQ-29 — Edición solo durante la captura:** WHILE la captura no se guarda, la app shall permitir editar o borrar trazo, nombre, rol o parentesco y nota de faltantes.
- **E03-REQ-30 — Inmutabilidad al guardar:** WHEN el Evento de entrega se guarda, el sistema shall volver inmutables firma, nombre, rol o parentesco y nota de faltantes ([INV-16](../../../prd-geokontrol/prd-geokontrol.md#invariants)).
- **E03-REQ-31 — Evento append-only:** El sistema shall registrar el Evento de entrega solo por inserción, sin permitir editar ni borrar uno guardado ([INV-16](../../../prd-geokontrol/prd-geokontrol.md#invariants)).
- **E03-REQ-32 — Un evento por pedido entregado:** El sistema shall registrar un Evento de entrega por cada Pedido entregado de la parada.
- **E03-REQ-33 — Firma compartida en la parada:** WHEN un cliente firma por varios Pedidos de la parada, la app shall permitir que el mismo trazo respalde cada Evento de entrega.
- **E03-REQ-34 — Pedidos no entregados sin evento:** IF un Pedido de la parada no se entrega, THEN el sistema shall no registrar Evento de entrega para ese Pedido.
- **E03-REQ-35 — Entrega parcial:** WHEN solo una parte de los Pedidos de la parada se entrega, el sistema shall registrar eventos solo para los entregados sin modificar los demás.
- **E03-REQ-36 — Pedido cancelado o ajeno rechazado:** IF un Pedido está cancelado o fuera de la parada del Viaje, THEN el sistema shall rechazar su Evento de entrega.
- **E03-REQ-37 — Sin cambio de estado del Pedido:** El sistema shall no modificar el estado del Pedido de `E01`/`E02` al capturar ni sincronizar un Evento de entrega.
- **E03-REQ-38 — Hora de captura y canal campo:** El sistema shall registrar en el Evento de entrega su hora de captura (`occurredAt` en UTC) y canal `campo` en la app.
- **E03-REQ-39 — Tipo de evidencia de campo:** El sistema shall marcar el Evento de entrega de campo con tipo de evidencia `firma` y referencia a firma y nota de faltantes.
- **E03-REQ-40 — Evidencia con canal:** El sistema shall guardar en cada Evento de entrega su canal de captura (`campo` o `mostrador`) y el tipo de evidencia que lo respalda ([INV-8](../../../prd-geokontrol/prd-geokontrol.md#invariants)).
- **E03-REQ-41 — Un solo evento por pedido:** El sistema shall rechazar un segundo Evento de entrega distinto para un Pedido que ya tiene uno.
- **E03-REQ-42 — Idempotencia del evento por UUIDv7:** WHEN llega un Evento de entrega con el mismo UUIDv7 ya guardado, el sistema shall responder éxito sin duplicarlo ni modificar el evento guardado ([INV-14](../../../prd-geokontrol/prd-geokontrol.md#invariants)).
- **E03-REQ-43 — Operador del evento desde el viaje:** El sistema shall resolver el operador del Evento de entrega desde el Viaje y su corrección registrada, nunca del dispositivo (`AD-5`).
- **E03-REQ-44 — Exposición opcional a E08:** WHERE exista un Evento de entrega de `E03`, el sistema shall exponer a `E08` su `occurredAt`, canal, tipo de evidencia y referencia como dato opcional.
- **E03-REQ-45 — Ausencia de evento no marca incompleto en E08:** El sistema shall permitir que `E08` mantenga válido el detalle por Pedido con el arribo de `E05` cuando no exista Evento de entrega de `E03`.

### Cola offline, puntos GPS de respaldo y sincronización

- **E03-REQ-46 — UUIDv7 generado en el dispositivo:** La app shall generar un UUIDv7 en el dispositivo para cada Evento de entrega, punto GPS y señal de cierre sugerido antes de sincronizarlos ([INV-14](../../../prd-geokontrol/prd-geokontrol.md#invariants)).
- **E03-REQ-47 — Elementos encolados:** La app shall encolar puntos GPS, Eventos de entrega y la señal de cierre sugerido cuando no haya conexión ([INV-14](../../../prd-geokontrol/prd-geokontrol.md#invariants)).
- **E03-REQ-48 — Estado sin señal:** WHILE no hay conexión, la app shall conservar la cola local y mostrar «Sin señal» con el número de pendientes.
- **E03-REQ-49 — Sincronización automática:** WHEN la app recupera conectividad o se abre con conexión, el sistema shall reintentar la sincronización de la cola automáticamente.
- **E03-REQ-50 — Reintento manual:** La app shall ofrecer al operador un reintento manual de sincronización de la cola.
- **E03-REQ-51 — Deduplicación al reintentar:** WHEN un elemento se reintenta, el sistema shall deduplicar Eventos por UUIDv7 y puntos por la llave del normalizador, sin duplicarlos ([INV-14](../../../prd-geokontrol/prd-geokontrol.md#invariants)).
- **E03-REQ-52 — Estado por elemento y contador:** La app shall mostrar al operador el estado de sincronización por elemento (`pendiente`, `sincronizado` o `error`) y un contador de pendientes.
- **E03-REQ-53 — Error permanente conservado:** IF un elemento falla de forma permanente, THEN la app shall mostrarlo como error con motivo, conservarlo en cola y permitir reintento.
- **E03-REQ-54 — Web solo muestra lo sincronizado:** El sistema shall mostrar en `apps/web` solo los Eventos de entrega y puntos sincronizados, nunca pendientes de la cola local.
- **E03-REQ-55 — Última sincronización visible:** El sistema shall mostrar al supervisor la última sincronización de cada teléfono emparejado.
- **E03-REQ-56 — Captura GPS solo con viaje en curso:** La app shall capturar la posición del teléfono solo mientras el Viaje publicado esté `en_curso`.
- **E03-REQ-57 — Puntos GPS siempre como respaldo:** WHILE el Viaje está `en_curso`, la app shall capturar puntos GPS como respaldo aunque la unidad tenga localizador (`AD-31`).
- **E03-REQ-58 — Cadencia de 60 y 300 segundos:** La app shall capturar la posición cada 60 s en movimiento y cada 300 s detenido, con la cadencia de `E05`.
- **E03-REQ-59 — Precisión y fix del punto:** La app shall registrar la precisión en metros y la marca de fix de cada punto GPS.
- **E03-REQ-60 — Fuente teléfono y unidad:** La app shall enviar cada punto al endpoint de sincronización con fuente `telefono` y la unidad del Viaje autorizado.
- **E03-REQ-61 — Normalizador único de E05:** El sistema shall enviar los puntos del teléfono al normalizador compartido de `E05`, sin permitir que la app escriba telemetría por su cuenta (`AD-8`).
- **E03-REQ-62 — Hora del teléfono corregida:** El sistema shall fechar cada punto del teléfono con la hora del teléfono corregida contra el servidor ([INV-2](../../../prd-geokontrol/prd-geokontrol.md#invariants)).
- **E03-REQ-63 — Precisión máxima de 100 metros:** El sistema shall guardar el punto del teléfono con `valid = false` cuando su precisión supere 100 m, sin mover la posición viva ni las geocercas (`E05`).
- **E03-REQ-64 — Preferencia del localizador:** El sistema shall guardar el punto del teléfono como corroboración y preferir el localizador cuando coinciden a menos de 90 s y 50 m (`AD-31`).
- **E03-REQ-65 — Sin ETA, alertas ni OSRM en el dispositivo:** La app shall no calcular ETA ni alertas de demora y no consultar OSRM ([INV-11](../../../prd-geokontrol/prd-geokontrol.md#invariants), [INV-13](../../../prd-geokontrol/prd-geokontrol.md#invariants)).
- **E03-REQ-66 — Indicador de GPS y permisos:** La app shall mostrar al operador el estado de captura GPS y, si faltan permisos de ubicación, un aviso con acceso a ajustes.
- **E03-REQ-67 — Acción de cierre sugerido en la app:** La app shall ofrecer al operador la acción de señalar el regreso al corralón para el Viaje `en_curso` publicado al dispositivo.
- **E03-REQ-68 — Condiciones de la señal:** IF el Viaje no está `en_curso` o no corresponde al Viaje publicado al dispositivo, THEN el sistema shall rechazar la señal de cierre sugerido.
- **E03-REQ-69 — Prueba de telemetría preferida:** El sistema shall aceptar la señal de cierre sugerido solo si la telemetría preferida de `E05` prueba la unidad dentro del corralón a esa hora.
- **E03-REQ-70 — Cierre sugerido antes de la compuerta:** WHEN la señal válida ocurre antes de la compuerta de `E05`, el sistema shall abrir o mantener `cierre_sugerido` sin cerrar el Viaje.
- **E03-REQ-71 — La señal no cierra el viaje:** El sistema shall no cerrar el Viaje ni escribir `close_source`, `closed_by` o `closed_at` por la acción del operador.
- **E03-REQ-72 — Señal en o después de la compuerta:** IF la señal ocurre en o después de la compuerta de `E05`, THEN el sistema shall no abrir `cierre_sugerido` y dejar el cierre a `E05`.
- **E03-REQ-73 — Señal encolada sin conexión:** WHILE no hay conexión, la app shall encolar la señal de cierre sugerido con UUIDv7 y hora de captura para evaluar al sincronizar.
- **E03-REQ-74 — Confirmación del cierre por supervisor:** El sistema shall mantener el cierre efectivo del Viaje como decisión del supervisor en `apps/web` según `E05`.

### Mostrador UJ-1a y consulta de evidencia

- **E03-REQ-75 — Captura en mostrador por el supervisor:** El sistema shall permitir al supervisor capturar un Evento de entrega en mostrador desde `apps/web`.
- **E03-REQ-76 — Condición de contingencia:** El sistema shall permitir la captura en mostrador cuando no hubo teléfono o el teléfono falló en campo.
- **E03-REQ-77 — Foto del documento obligatoria:** La captura en mostrador shall exigir una fotografía del documento firmado por el cliente.
- **E03-REQ-78 — Canal mostrador:** El sistema shall marcar el Evento de entrega de mostrador con canal `mostrador`.
- **E03-REQ-79 — Tipo de evidencia foto_documento:** El sistema shall marcar el Evento de entrega de mostrador con tipo de evidencia `foto_documento` y referencia a la fotografía.
- **E03-REQ-80 — Evento por pedido en mostrador:** El sistema shall registrar un Evento de mostrador por Pedido cubierto y permitir compartir la misma fotografía entre esos eventos.
- **E03-REQ-81 — Plazo hasta el congelamiento del veredicto:** El sistema shall permitir la captura en mostrador con el Viaje `en_curso` o `cerrado` mientras el Veredicto de continuidad de `E05` no esté congelado.
- **E03-REQ-82 — Rechazo fuera de estado o plazo:** IF el Viaje está `asignado`, `cancelado` o su Veredicto está congelado, THEN el sistema shall rechazar la captura en mostrador con un error explícito.
- **E03-REQ-83 — Autor y hora de captura en mostrador:** El sistema shall guardar en el Evento de entrega de mostrador el autor de la sesión web del supervisor y la hora de captura.
- **E03-REQ-84 — Hora de captura sin retroactividad:** El sistema shall fechar el Evento de mostrador con la hora de captura y no aceptar una fecha retroactiva declarada.
- **E03-REQ-85 — Inmutabilidad del evento de mostrador:** El sistema shall no permitir editar ni borrar un Evento de entrega de mostrador guardado ([INV-16](../../../prd-geokontrol/prd-geokontrol.md#invariants)).
- **E03-REQ-86 — Consulta de evidencia por dueño y supervisor:** El sistema shall permitir al dueño y al supervisor consultar los Eventos de entrega en solo lectura.
- **E03-REQ-87 — Contenido de la consulta de evidencia:** La consulta shall mostrar canal, tipo de evidencia, hora, autor de mostrador, nombre, rol/nota, faltantes; en mostrador, los campos de recepción quedan nulos con `No capturado por separado · ver documento firmado`.
- **E03-REQ-88 — Consulta de firma y fotografía:** La consulta shall incluir la imagen de la firma de campo y la fotografía del documento firmado de mostrador.
- **E03-REQ-89 — Dueño en solo lectura:** El sistema shall no ofrecer al dueño acciones de captura, edición, sincronización forzada ni descarte sobre la evidencia.
- **E03-REQ-90 — Rechazo a vendedor y administrador:** IF un Usuario con rol `vendedor` o `administrador` solicita las vistas o la API de evidencia de `E03`, THEN el sistema shall rechazar el acceso.
- **E03-REQ-91 — Mostrador reservado al supervisor:** El sistema shall no permitir la captura en mostrador al dueño, al vendedor, al administrador ni a la app móvil.
- **E03-REQ-92 — Aislamiento por empresa:** El sistema shall limitar cada consulta y credencial a los datos de la empresa desplegada ([INV-15](../../../prd-geokontrol/prd-geokontrol.md#invariants)).
- **E03-REQ-93 — Evento de mostrador expuesto a E08:** El sistema shall exponer a `E08` el Evento de entrega de mostrador con `occurredAt`, canal `mostrador` y evidencia `foto_documento`.

### Corrección de tripulación de un viaje ya ocurrido (OQ-6)

- **E03-REQ-94 — Corrección de viaje cerrado hasta congelar:** El sistema shall permitir al supervisor corregir operador y ayudantes de un Viaje `cerrado` con Veredicto de `E05` no congelado.
- **E03-REQ-95 — Exclusiva del supervisor:** El sistema shall permitir la corrección de tripulación de un Viaje cerrado solo al rol `supervisor`.
- **E03-REQ-96 — Unidad inmutable:** IF la corrección incluye una unidad distinta de la del Viaje, THEN el sistema shall rechazarla sin cambiar la unidad ([INV-19](../../../prd-geokontrol/prd-geokontrol.md#invariants)).
- **E03-REQ-97 — Rechazo con veredicto congelado:** IF el Veredicto del Viaje cerrado está congelado, THEN el sistema shall rechazar la corrección de tripulación.
- **E03-REQ-98 — Rechazo de viaje cancelado:** IF el Viaje está `cancelado`, THEN el sistema shall rechazar la corrección de tripulación.
- **E03-REQ-99 — Auditoría de la corrección:** El sistema shall registrar cada corrección con autor (supervisor de la sesión), hora, valores anteriores y nuevos de operador y ayudantes, y motivo opcional.
- **E03-REQ-100 — Evidencia de entrega intacta:** El sistema shall conservar sin reescribir la firma, la nota de faltantes y los Eventos de entrega del Viaje al corregir la tripulación.
- **E03-REQ-101 — Identidad desde la tripulación corregida:** El sistema shall resolver la identidad del operador de los Eventos de entrega desde la tripulación corregida vigente, nunca del dispositivo.
- **E03-REQ-102 — Historial append-only de correcciones:** El sistema shall conservar el historial de correcciones en solo adición, sin borrar correcciones anteriores.
- **E03-REQ-103 — Sin cambios en el resto del viaje:** El sistema shall no modificar paradas, Pedidos, ruta planeada, horas del Viaje ni Veredicto al corregir la tripulación.
- **E03-REQ-104 — Sin cuenta de operador:** El sistema shall registrar la corrección con una cuenta web de Usuario, sin crear ni usar cuenta o sesión de operador.

## Instrumentation

- **`OKR-1 / KR-1.2` — medida y bandas:** la medida es «Viajes con telemetría y eventos completos» con veredicto de continuidad al cierre, mensual; `Baseline` 0 %, `Passable` 70 %, `Good` 90 %, `Excellent` 98 %. `E03` no redefine el veredicto guardado de `E05` ni el umbral de `OQ-14`; su aporte es la completitud de los Eventos de entrega y los puntos GPS de respaldo del teléfono que alimentan la cobertura y el veredicto cuando la unidad no tiene localizador.
- **Cláusula medible de `E03` — eventos completos:** en la lectura mensual sobre Viajes cerrados con paradas de entrega, un Viaje cuenta con eventos completos cuando cada parada de entrega tiene al menos un Evento de entrega y cada Evento registra canal (`campo` o `mostrador`), tipo de evidencia y referencia; los Viajes con paradas de entrega sin evento cuentan incompletos. Las entregas parciales y los pedidos no entregados no generan evento y se reportan como excepción operativa; `E03` no inventa estado de Pedido. La medición se apoya en `E03-REQ-30`, `E03-REQ-32`, `E03-REQ-40`, `E03-REQ-41`, `E03-REQ-44`, `E03-REQ-54`, `E03-REQ-75`..`E03-REQ-82` y `E03-REQ-85`.
- **Cláusula medible de `E03` — captura sin conexión:** una entrega hecha sin conexión aparece completa, con firma, nota y canal, al sincronizar, sin duplicar eventos ni puntos (`E03-REQ-46`..`E03-REQ-55`); una entrega sin teléfono o con teléfono fallido queda respaldada por la evidencia de mostrador con foto del documento (`E03-REQ-75`..`E03-REQ-80`).
- **Contramétricas de `E03`:** (1) proporción de entregas de campo frente a entregas de mostrador, para detectar si la app no se está usando o los teléfonos fallan; (2) eventos pendientes o en error en cola por dispositivo y antigüedad máxima del elemento más viejo; (3) entregas rechazadas por veredicto congelado o viaje no elegible; (4) señales de cierre sugerido rechazadas por falta de prueba de telemetría, para vigilar que el botón no sustituya la regla de `E05`; (5) eventos sin canal o tipo de evidencia, que deben ser cero (`INV-8`).
- **Trazabilidad de roles y autoría:** toda captura en mostrador guarda autor de sesión web y hora (`E03-REQ-83`); toda corrección de tripulación guarda autor, hora, valores anteriores y nuevos (`E03-REQ-99`); ninguna operación de `E03` se autoriza por una sesión de operador (`AD-5`); dueño y supervisor leen en solo lectura y vendedor/administrador quedan fuera (`E03-REQ-86`..`E03-REQ-91`).
- **Datos que heredan otras épicas:** `E05` recibe los puntos del teléfono por el normalizador único y la señal de cierre sugerido sin cambiar su regla de cierre (`E03-REQ-61`, `E03-REQ-69`..`E03-REQ-74`); `E08` lee por Pedido `occurredAt`, canal y evidencia como dato opcional (`E03-REQ-44`, `E03-REQ-45`, `E03-REQ-93`); `E02` recibe la corrección de tripulación de viaje cerrado antes de congelar con auditoría (`E03-REQ-94`..`E03-REQ-103`).

## Seams

| Lado externo / épica | Qué cruza | Quién manda | Qué pasa si no está disponible |
|---|---|---|---|
| `E02` — despacho | `trips` (`id`, `status`, `unit_id`, `operational_date`, `started_at`, `closed_at`), `trip_stops`, `trip_stop_orders`, `orders` con folio y datos de entrega, `trip_planned_routes`, tripulación (`operators`, `trip_assistants`) y extensión aditiva de `PATCH /crew` para viaje cerrado no congelado | `E02` entrega la hoja de ruta publicada, las paradas, los pedidos, el reloj y la tripulación; `E03` los lee sin modificar paradas, pedidos, ruta ni horas. La corrección de viaje cerrado es aditiva y conserva `TRIP_UNIT_IMMUTABLE` y `dispatch_events:crew_corrected` | Sin viaje publicado no hay hoja de ruta en la app; si el viaje no está `asignado`/`en_curso` o el pedido está cancelado, la app no captura ese viaje o pedido; sin veredicto no congelado se rechaza la captura en mostrador y la corrección de tripulación |
| `E05` — seguimiento en vivo | Normalizador compartido `packages/telemetry` (`normalizeAndStore`, `source = 'telefono'`, identidad de dispositivo, `PHONE_MAX_ACCURACY_M = 100`, llave de contenido y preferencia `AD-31`), `telemetry_points`, `unit_reporting`, `geofence_events`, alerta `cierre_sugerido`, `trip_verdicts.frozen_at` y compuerta de regreso | `E05` es dueño del normalizador, la telemetría, las geocercas, el veredicto y el cierre; `E03` solo llama al normalizador desde su endpoint de sincronización y señala la llegada para `cierre_sugerido`; no escribe telemetría por su cuenta ni calcula ETA/alertas | Sin conectividad los puntos, eventos y la señal quedan en cola local; si el normalizador rechaza un punto por cuarentena o precisión, el punto no mueve posición viva ni geocercas; sin veredicto congelado no aplica la ventana de mostrador; si la telemetría no prueba corralón, la señal de cierre sugerido se rechaza |
| `E08` — análisis | Evento de entrega por Pedido (`occurredAt`, canal `campo`/`mostrador`, tipo de evidencia `firma`/`foto_documento` y referencia) como dato adicional opcional; `E08-REQ-26` ruta positiva | `E03` es dueño del Evento de entrega; `E08` lo muestra cuando existe sin exigirlo | Sin `E03`, el detalle por Pedido de `E08` sigue válido con el arribo de `E05`; `E03` no bloquea a `E08` y `E08` no bloquea a `E03`. La ruta positiva de `E08-REQ-26` se verifica cuando exista el contrato de `E03`; la ruta de ausencia ya se prueba en `E08-S1` |
| `E01` — comercial y auth (`AD-14`) | Sesión opaca web, roles `vendedor`, `supervisor`, `dueño`, `administrador`, sobre de errores y patrón de foto autenticada; autenticación separada de dispositivo móvil | `E01` autentica la web y autoriza roles; `E03` acepta solo `supervisor` para captura/administración de teléfonos/corrección y `dueño` + `supervisor` para lectura de evidencia; rechaza `vendedor` y `administrador`. La credencial de dispositivo es de `E03`, sin cuenta de operador (`AD-5`) | Sin sesión web válida no hay captura en mostrador ni consulta ni corrección; sin credencial de dispositivo vigente no hay hoja de ruta ni sincronización; otro rol recibe rechazo |
| `E07` — dispositivos | Sin cruce de datos: `E07` administra localizadores FMC130/FMC003 y su salud; `E03` administra teléfonos y su credencial | `E07` conserva su alcance y su compuerta FMC130/`E08`; el teléfono no es un localizador de `devices` ni entra a la línea diaria de `E07` | No aplica: `E03` no depende de la instalación de localizadores para operar; si no hay teléfono, la entrega se captura en mostrador |
| OSRM (red interna) | Nada: `E03` y la app no consultan OSRM ni reciben cliente OSRM | `E02`/`E05` usan OSRM para ruta y ETA; `E03` solo muestra la hoja de ruta ya calculada por `E02` y nunca calcula rutas ni ETA en el dispositivo (`INV-11`, `INV-13`) | No hay degradación de `E03` por OSRM; la hoja de ruta ya viene calculada por `E02`; si falta la ruta en la hoja, `E03` no la inventa |

## Product specifics

No aplica: la épica es una app móvil interna de captura en campo y una vista web interna de evidencia y corrección para una operación de reparto; no usa modelos generativos, no es producto de consumo ni hardware embebido. La distribución Android interna (APK/EAS o sideload) y las versiones exactas de React Native y Expo se registran en el contrato de `E03`; la decisión de producto de distribución interna está cerrada (`E03-REQ-01`).

## Changes to the parent

Deltas acordados el 2026-12-25. El PRD de la iniciativa los incorporó el 2026-12-25 (`v1.8.0`); la espina de arquitectura y la extensión aditiva del contrato/diseño de `E02` los sincroniza el arquitecto:

- **Entrada `E03` del mapa de épicas:** «Lo usan el operador y el cliente» pasa a «lo usan el operador en campo, el cliente al firmar, el supervisor en mostrador y el dueño/supervisor en consulta de solo lectura»; «Guardado para esta épica» suma: firma con trazo y nombre de quien recibe, rol/nota opcional y nota de faltantes amarrada; firma y nota inmutables al guardar; evento de entrega por pedido con canal `campo`/`mostrador` y tipo de evidencia; cola offline de puntos, eventos y señal de regreso con UUIDv7; GPS de respaldo solo con viaje `en_curso` y cadencia de `E05`; emparejamiento del teléfono por código temporal por viaje publicado y revocación inmediata del supervisor; mostrador con foto obligatoria hasta el congelamiento del veredicto; cierre sugerido del operador sin cerrar el viaje; corrección de tripulación de viaje cerrado antes de congelar; app Android React Native + Expo con distribución interna por APK; y lectura opcional de `E08` sin bloquearse mutuamente.
- **UJ-1 de la iniciativa:** el paso 5 (operador entrega y firma) aclara que la firma captura trazo y nombre de quien recibe, rol/nota opcional, y que la identidad del operador sale del viaje; el paso 6 (nota de faltantes) aclara que la nota va amarrada a la firma y que sin firma no se guarda evento. El paso 8 (cierre) suma que el operador puede señalar el regreso para `cierre_sugerido`, pero el cierre efectivo sigue siendo automático de `E05` o manual del supervisor.
- **UJ-1a de la iniciativa:** el paso 3 aclara que el supervisor captura con foto obligatoria del documento firmado cuando no hubo teléfono o el teléfono falló; el paso 4 aclara que la evidencia queda marcada como mostrador con canal y tipo `foto_documento`, dentro de la ventana hasta el congelamiento del veredicto; el dueño y el supervisor la consultan en solo lectura.
- **OQ-6 cerrada:** se retira de la tabla de decisiones diferidas del PRD de la iniciativa y de las preguntas abiertas del ticket de la épica; pasa a decisiones cerradas: solo supervisor, viaje cerrado con veredicto no congelado, unidad inmutable, autor/hora/valores anteriores y nuevos y motivo opcional, evidencia de entrega no reescrita, identidad del operador desde la tripulación corregida. Se registra como extensión aditiva del contrato de `E02` (`PATCH /crew` sobre viaje `cerrado` antes de `frozen_at`).
- **Invariantes, OKRs y sustantivos:** sin cambios en `INV-1`, `INV-2`, `INV-8`, `INV-11`, `INV-13`, `INV-14`, `INV-15`, `INV-16`, `INV-19`, `KR-1.2` ni `CAP-3`. El sustantivo **Evento de entrega** conserva sus estados `capturado en campo` y `capturado en mostrador` y suma: un evento por pedido, canal de captura, tipo de evidencia (`firma` o `foto_documento`), `occurredAt`, autor y hora de captura, y solo adición; **Pedido** no cambia de estado por `E03`; **Dispositivo** admite el teléfono del operador con credencial propia de `E03` sin cuenta de operador. No se agregan sustantivos compartidos nuevos.
- **Espina / Contract Index:** la fila «Sincronización de la app y cola offline» sigue `open` hasta el diseño de `E03`, ahora con dueño `E03` y alcance cerrado por este PRD; al diseñar `E03` deben quedar escritos: autenticación por dispositivo y emparejamiento por código temporal por viaje publicado, revocación y re-vinculación con cola retenida, evento de entrega append-only por pedido, endpoint de sincronización que llama al normalizador único de `E05`, fotografía de documento servida por API autenticada, señal de `cierre_sugerido` sin `close_source` nuevo y extensión aditiva de `PATCH /crew` para viaje cerrado antes de congelar. `AD-5` y `AD-8` no cambian; `AD-14` debe precisar que el supervisor administra teléfonos (emparejar/revocar) y captura/consulta la evidencia de mostrador, que dueño y supervisor consultan la evidencia en solo lectura, y que vendedor y administrador quedan fuera; el operador en `apps/mobile` sigue sin sesión.
- **Orden de arranque y dependencias:** `E03` sigue esperando a `E05` para conectar la cola offline al normalizador único (`AD-8`) y a `E02` para viajes publicados y la extensión aditiva de tripulación; no depende de `E07` ni de la compuerta FMC130/`E08`, que no se reabren. `E08` sigue con dependencia blanda de `E03`; la ruta positiva de `E08-REQ-26` se verifica cuando exista el contrato de `E03`.
- **Stack:** la fila React Native/Expo de la espina debe registrar que la versión exacta se fija al abrir `E03` (React Native + Expo vigente, Android, distribución interna APK/EAS o sideload); no se fija una versión en este PRD.
- **UX:** Sally debe producir el diseño de épica `ux-epic-entrega-firmada` (app móvil: hoja de ruta, firma táctil, nota de faltantes, estados de cola y GPS, acción de cierre sugerido; web: mostrador con foto, consulta de evidencia, administración de teléfonos y corrección de tripulación) antes de construir; el sistema UX ya fija objetivos táctiles, Modo Día/Noche y el estado «Cola offline móvil».

## Chunky story slice map

| Historia | Resultado verificable de punta a punta | Recorridos | Requisitos |
|---|---|---|---|
| **E03-S1 — Dispositivo emparejado y hoja de ruta sin conexión** | El supervisor empareja un teléfono desde `apps/web` con un código temporal de un solo uso para un viaje publicado; la app canjea el código por una credencial propia del dispositivo, descarga la hoja de ruta del viaje y la muestra sin conexión con paradas, pedidos y folios; el operador no tiene cuenta ni sesión y su identidad sale del viaje; el supervisor revoca el teléfono al instante y la revocación conserva la cola local; un teléfono prestado se revoca y re-vincula sin transferir identidad; solo se ve el viaje autorizado. | `E03-UJ-1` (1–2), `E03-UJ-5` (1) | `E03-REQ-01`..`E03-REQ-21` |
| **E03-S2 — Firma en campo, nota de faltantes y evento por pedido** | El operador captura en campo la entrega de cada pedido con trazo y nombre de quien recibe, rol/nota opcional y nota de faltantes opcional amarrada; antes de guardar corrige trazo, nombre y nota; al guardar firma y evento quedan inmutables (`INV-16`); sin firma no hay evento; una firma puede respaldar varios pedidos de la parada pero cada pedido conserva su evento; los pedidos no entregados o parciales no reciben evento; `E03` no cambia el estado del pedido; el evento guarda `occurredAt`, canal `campo` y tipo `firma`; un segundo evento por pedido se rechaza y el reintento por UUIDv7 no duplica; `E08` recibe el evento como dato opcional sin exigirlo. | `E03-UJ-1` (3–4), `E03-UJ-3` (1–2) | `E03-REQ-22`..`E03-REQ-45` |
| **E03-S3 — Cola offline, GPS de respaldo y sincronización** | La app encola puntos GPS, eventos y la señal de cierre sugerido con UUIDv7 generado en el dispositivo; sin conexión conserva todo y muestra «Sin señal» con contador; al recuperar conectividad reintenta automático o manual sin duplicar; el operador ve estado por elemento y la web solo muestra lo sincronizado con la última sincronización; nada se descarta en silencio y la app avisa antes de agotar espacio; solo captura GPS con el viaje `en_curso`, siempre como respaldo, con cadencia 60/300 s, precisión y fix; los puntos pasan por el normalizador único de `E05` con fuente `telefono`, precisión >100 m inválida, hora corregida y preferencia de localizador (`AD-31`); la app no calcula ETA, alertas ni consulta OSRM (`INV-11`, `INV-13`). | `E03-UJ-1` (5–6), `E03-UJ-5` (1–3) | `E03-REQ-46`..`E03-REQ-66` |
| **E03-S4 — Mostrador UJ-1a y consulta de evidencia** | El supervisor captura en mostrador cuando no hubo teléfono o el teléfono falló, con foto obligatoria del documento firmado, un evento por pedido cubierto con canal `mostrador` y tipo `foto_documento`, autor y hora de captura, solo con viaje `en_curso` o `cerrado` y veredicto no congelado; fuera de estado o plazo rechaza; el evento es inmutable; dueño y supervisor lo consultan en solo lectura con firma o foto y todos los campos; vendedor y administrador son rechazados; la captura queda reservada al supervisor; `E08` lee el evento de mostrador como dato opcional. | `E03-UJ-2` (1–4), `E03-UJ-3` (1–3) | `E03-REQ-75`..`E03-REQ-93` |
| **E03-S5 — Cierre sugerido del operador y corrección de tripulación ya ocurrida** | La app ofrece la acción de señalar regreso al corralón para el viaje `en_curso` publicado; la señal se encola sin conexión y solo abre o mantiene `cierre_sugerido` cuando la telemetría preferida de `E05` prueba corralón antes de la compuerta, sin cerrar el viaje ni escribir `close_source`/`closed_by`/`closed_at`; en o después de la compuerta no abre `cierre_sugerido`; el supervisor confirma el cierre en web según `E05`. El supervisor corrige operador y ayudantes de un viaje cerrado mientras el veredicto de `E05` no esté congelado, sin cambiar la unidad (`INV-19`), con autor, hora, valores anteriores y nuevos y motivo opcional; rechaza veredicto congelado o viaje cancelado; conserva sin reescribir la evidencia de entrega y resuelve la identidad del operador desde la tripulación corregida; no modifica paradas, pedidos, ruta, horas ni veredicto; el historial es append-only. | `E03-UJ-4` (1–4), `E03-UJ-5` (4–5) | `E03-REQ-67`..`E03-REQ-74`, `E03-REQ-94`..`E03-REQ-104` |

**Orden y dependencias propuestas:** `E03-S1` primero (habilita dispositivo, hoja de ruta y publicación); `E03-S2` después de `S1`; `E03-S3` después de `S1` y `S2` (usa la cola de eventos y el normalizador de `E05`); `E03-S4` puede ir en paralelo con `S2`/`S3` una vez `S1` fija roles y dispositivo, porque solo depende de `E02`, `E05` y `E01`; `E03-S5` después de `S3` y de la extensión aditiva de `E02`/`E05`. La corrección de tripulación de `S5` no requiere la app y puede adelantarse si Sofía necesita cerrar `OQ-6` antes de construir la app.

### 100% REQ Coverage Matrix

| Requisito / Invariante | Historia dueña |
|---|---|
| `E03-REQ-01` — App móvil del operador | `E03-S1` |
| `E03-REQ-02` — Autenticación por dispositivo | `E03-S1` |
| `E03-REQ-03` — Sin cuenta de operador | `E03-S1` |
| `E03-REQ-04` — Identidad desde el viaje | `E03-S1` |
| `E03-REQ-05` — Permisos acotados de la credencial | `E03-S1` |
| `E03-REQ-06` — Emparejamiento por el supervisor | `E03-S1` |
| `E03-REQ-07` — Código por viaje publicado | `E03-S1` |
| `E03-REQ-08` — Canje por credencial del dispositivo | `E03-S1` |
| `E03-REQ-09` — Rechazo de código inválido | `E03-S1` |
| `E03-REQ-10` — Revocación inmediata | `E03-S1` |
| `E03-REQ-11` — Rechazo de dispositivo revocado | `E03-S1` |
| `E03-REQ-12` — Teléfono prestado o cambiado | `E03-S1` |
| `E03-REQ-13` — Vigencia de la credencial | `E03-S1` |
| `E03-REQ-14` — Cola retenida al revocar | `E03-S1` |
| `E03-REQ-15` — Sincronización tras re-vincular | `E03-S1` |
| `E03-REQ-16` — Descarte explícito de pendientes | `E03-S1` |
| `E03-REQ-17` — Prohibición de descarte silencioso | `E03-S1` |
| `E03-REQ-18` — Conservación y aviso de almacenamiento | `E03-S1` |
| `E03-REQ-19` — Contenido de la hoja de ruta | `E03-S1` |
| `E03-REQ-20` — Hoja de ruta sin conexión | `E03-S1` |
| `E03-REQ-21` — Límite al viaje autorizado | `E03-S1` |
| `E03-REQ-22` — Captura por pedido | `E03-S2` |
| `E03-REQ-23` — Trazo de firma obligatorio | `E03-S2` |
| `E03-REQ-24` — Nombre de quien recibe obligatorio | `E03-S2` |
| `E03-REQ-25` — Rol o parentesco opcional | `E03-S2` |
| `E03-REQ-26` — Nota de faltantes opcional | `E03-S2` |
| `E03-REQ-27` — Nota amarrada a la firma | `E03-S2` |
| `E03-REQ-28` — Sin firma no se guarda evento | `E03-S2` |
| `E03-REQ-29` — Edición solo durante la captura | `E03-S2` |
| `E03-REQ-30` — Inmutabilidad al guardar | `E03-S2` |
| `E03-REQ-31` — Evento append-only | `E03-S2` |
| `E03-REQ-32` — Un evento por pedido entregado | `E03-S2` |
| `E03-REQ-33` — Firma compartida en la parada | `E03-S2` |
| `E03-REQ-34` — Pedidos no entregados sin evento | `E03-S2` |
| `E03-REQ-35` — Entrega parcial | `E03-S2` |
| `E03-REQ-36` — Pedido cancelado o ajeno rechazado | `E03-S2` |
| `E03-REQ-37` — Sin cambio de estado del Pedido | `E03-S2` |
| `E03-REQ-38` — Hora de captura y canal campo | `E03-S2` |
| `E03-REQ-39` — Tipo de evidencia de campo | `E03-S2` |
| `E03-REQ-40` — Evidencia con canal | `E03-S2` |
| `E03-REQ-41` — Un solo evento por pedido | `E03-S2` |
| `E03-REQ-42` — Idempotencia del evento por UUIDv7 | `E03-S2` |
| `E03-REQ-43` — Operador del evento desde el viaje | `E03-S2` |
| `E03-REQ-44` — Exposición opcional a E08 | `E03-S2`, `E03-S4` |
| `E03-REQ-45` — Ausencia de evento no marca incompleto en E08 | `E03-S2` |
| `E03-REQ-46` — UUIDv7 generado en el dispositivo | `E03-S3` |
| `E03-REQ-47` — Elementos encolados | `E03-S3` |
| `E03-REQ-48` — Estado sin señal | `E03-S3` |
| `E03-REQ-49` — Sincronización automática | `E03-S3` |
| `E03-REQ-50` — Reintento manual | `E03-S3` |
| `E03-REQ-51` — Deduplicación al reintentar | `E03-S3` |
| `E03-REQ-52` — Estado por elemento y contador | `E03-S3` |
| `E03-REQ-53` — Error permanente conservado | `E03-S3` |
| `E03-REQ-54` — Web solo muestra lo sincronizado | `E03-S3` |
| `E03-REQ-55` — Última sincronización visible | `E03-S3` |
| `E03-REQ-56` — Captura GPS solo con viaje en curso | `E03-S3` |
| `E03-REQ-57` — Puntos GPS siempre como respaldo | `E03-S3` |
| `E03-REQ-58` — Cadencia de 60 y 300 segundos | `E03-S3` |
| `E03-REQ-59` — Precisión y fix del punto | `E03-S3` |
| `E03-REQ-60` — Fuente teléfono y unidad | `E03-S3` |
| `E03-REQ-61` — Normalizador único de E05 | `E03-S3` |
| `E03-REQ-62` — Hora del teléfono corregida | `E03-S3` |
| `E03-REQ-63` — Precisión máxima de 100 metros | `E03-S3` |
| `E03-REQ-64` — Preferencia del localizador | `E03-S3` |
| `E03-REQ-65` — Sin ETA, alertas ni OSRM en el dispositivo | `E03-S3` |
| `E03-REQ-66` — Indicador de GPS y permisos | `E03-S3` |
| `E03-REQ-67` — Acción de cierre sugerido en la app | `E03-S5` |
| `E03-REQ-68` — Condiciones de la señal | `E03-S5` |
| `E03-REQ-69` — Prueba de telemetría preferida | `E03-S5` |
| `E03-REQ-70` — Cierre sugerido antes de la compuerta | `E03-S5` |
| `E03-REQ-71` — La señal no cierra el viaje | `E03-S5` |
| `E03-REQ-72` — Señal en o después de la compuerta | `E03-S5` |
| `E03-REQ-73` — Señal encolada sin conexión | `E03-S5` |
| `E03-REQ-74` — Confirmación del cierre por supervisor | `E03-S5` |
| `E03-REQ-75` — Captura en mostrador por el supervisor | `E03-S4` |
| `E03-REQ-76` — Condición de contingencia | `E03-S4` |
| `E03-REQ-77` — Foto del documento obligatoria | `E03-S4` |
| `E03-REQ-78` — Canal mostrador | `E03-S4` |
| `E03-REQ-79` — Tipo de evidencia foto_documento | `E03-S4` |
| `E03-REQ-80` — Evento por pedido en mostrador | `E03-S4` |
| `E03-REQ-81` — Plazo hasta el congelamiento del veredicto | `E03-S4` |
| `E03-REQ-82` — Rechazo fuera de estado o plazo | `E03-S4` |
| `E03-REQ-83` — Autor y hora de captura en mostrador | `E03-S4` |
| `E03-REQ-84` — Hora de captura sin retroactividad | `E03-S4` |
| `E03-REQ-85` — Inmutabilidad del evento de mostrador | `E03-S4` |
| `E03-REQ-86` — Consulta de evidencia por dueño y supervisor | `E03-S4` |
| `E03-REQ-87` — Contenido de la consulta de evidencia | `E03-S4` |
| `E03-REQ-88` — Consulta de firma y fotografía | `E03-S4` |
| `E03-REQ-89` — Dueño en solo lectura | `E03-S4` |
| `E03-REQ-90` — Rechazo a vendedor y administrador | `E03-S4` |
| `E03-REQ-91` — Mostrador reservado al supervisor | `E03-S4` |
| `E03-REQ-92` — Aislamiento por empresa | `E03-S1`, `E03-S2`, `E03-S3`, `E03-S4`, `E03-S5` |
| `E03-REQ-93` — Evento de mostrador expuesto a E08 | `E03-S4` |
| `E03-REQ-94` — Corrección de viaje cerrado hasta congelar | `E03-S5` |
| `E03-REQ-95` — Exclusiva del supervisor | `E03-S5` |
| `E03-REQ-96` — Unidad inmutable | `E03-S5` |
| `E03-REQ-97` — Rechazo con veredicto congelado | `E03-S5` |
| `E03-REQ-98` — Rechazo de viaje cancelado | `E03-S5` |
| `E03-REQ-99` — Auditoría de la corrección | `E03-S5` |
| `E03-REQ-100` — Evidencia de entrega intacta | `E03-S5` |
| `E03-REQ-101` — Identidad desde la tripulación corregida | `E03-S5` |
| `E03-REQ-102` — Historial append-only de correcciones | `E03-S5` |
| `E03-REQ-103` — Sin cambios en el resto del viaje | `E03-S5` |
| `E03-REQ-104` — Sin cuenta de operador | `E03-S5` |
| `INV-1` — Fuente declarada | `E03-S3` |
| `INV-2` — Hora por fuente | `E03-S3` |
| `INV-6` — Puntos atrasados sin ruido | `E03-S3` |
| `INV-8` — Evidencia con canal | `E03-S2`, `E03-S4` |
| `INV-10` — Ruta planeada intacta | `E03-S1`, `E03-S5` |
| `INV-11` — Ruteo solo por el backend | `E03-S3` |
| `INV-13` — ETA y alertas en el backend | `E03-S3` |
| `INV-14` — Cola offline | `E03-S1`, `E03-S3`, `E03-S5` |
| `INV-15` — Aislamiento por empresa | `E03-S1`, `E03-S2`, `E03-S3`, `E03-S4`, `E03-S5` |
| `INV-16` — Firma inmutable | `E03-S2`, `E03-S4` |
| `INV-17` — Punto de telemetría inmutable | `E03-S3` |
| `INV-19` — Se corrige la persona, no la unidad | `E03-S5` |

Cobertura: 104/104 requisitos, 5/5 historias con al menos un recorrido y 11/11 invariantes tocados con historia dueña.

## Open questions

Las once preguntas de producto quedaron cerradas con el dueño el 2026-12-25. No quedan preguntas de producto abiertas que bloqueen esta épica.

| ID | Decisión cerrada (dueño, 2026-12-25) |
|---|---|
| `E03-OQ-01` | **OQ-6 — corrección de tripulación:** solo supervisor; viaje cerrado mientras el veredicto de `E05` no esté congelado; unidad inmutable; autor, hora, valores anteriores y nuevos y motivo opcional; evidencia de entrega no reescrita; identidad del operador desde la tripulación corregida vigente. |
| `E03-OQ-02` | **Cierre de viaje por el operador:** no hay tercer disparador de `closeTrip`; la app solo señala regreso para `cierre_sugerido` cuando el viaje está `en_curso`, es el viaje publicado y la telemetría preferida de `E05` prueba corralón antes de la compuerta; encolado sin conexión; no cierra ni escribe `close_source`/`closed_by`/`closed_at`; el supervisor confirma el cierre en web según `E05`. |
| `E03-OQ-03` | **Firma digital en campo:** trazo y nombre de quien recibe obligatorios; rol o parentesco y nota opcionales; nota de faltantes opcional amarrada a la firma; solo se edita mientras se captura; al guardar todo es inmutable (`INV-16`); sin firma no se guarda evento de entrega. |
| `E03-OQ-04` | **Evidencia en mostrador (`UJ-1a`):** aplica cuando no hubo teléfono o el teléfono falló, se apagó, quedó sin batería o impidió la firma en campo; captura solo supervisor; foto del documento firmado obligatoria; canal `mostrador` y tipo `foto_documento`; viaje `en_curso` o `cerrado` hasta que el veredicto de `E05` se congele; dueño y supervisor consultan en solo lectura incluida la imagen; vendedor y administrador rechazados. |
| `E03-OQ-05` | **Puntos GPS de respaldo del teléfono:** captura solo con viaje `en_curso`; siempre como respaldo aunque haya localizador; cadencia de `E05` (60 s en movimiento / 300 s detenido); precisión y fix registrados; precisión >100 m inválida en el normalizador; nunca define presencia frente al localizador (`AD-31`); sin ETA, alertas ni OSRM en el dispositivo (`INV-11`, `INV-13`). |
| `E03-OQ-06` | **Cola offline y sincronización:** encola puntos GPS, eventos de entrega y señal de cierre sugerido con UUIDv7 generado en el dispositivo; sin señal conserva y muestra estado y contador; al recuperar conectividad reintenta automático y manual sin duplicar; operador ve estado por elemento; web solo muestra lo sincronizado con la última sincronización; nada se descarta en silencio; límites técnicos de almacenamiento/compresión los fija arquitectura con aviso al operador. |
| `E03-OQ-07` | **Autenticación por dispositivo (`AD-5`):** supervisor empareja desde `apps/web` con código/QR temporal de un solo uso por viaje publicado; la app lo canjea por credencial propia del dispositivo; revocación inmediata; teléfono prestado/cambiado se revoca y re-vincula; sin cuenta ni sesión de operador; identidad desde el viaje y su corrección; credencial sin expiración automática. |
| `E03-OQ-08` | **Revocación con cola pendiente:** la revocación conserva la cola local; al re-vincular con código nuevo se sincroniza lo que corresponde a viajes de la misma unidad y el resto se conserva para re-vinculación o descarte explícito del supervisor con autor, hora y cantidad. |
| `E03-OQ-09` | **Pedidos, paradas y `E08`:** un evento por pedido con `occurredAt`, canal, tipo de evidencia y referencia; una firma puede respaldar varios pedidos de la parada pero cada pedido conserva su evento; entregas parciales y pedidos no entregados no reciben evento para los no entregados; cancelados/reprogramados los resuelve su épica; eventos solo de adición; `E03` no cambia estados de `E01`/`E02`; `E08` lee hora, canal y evidencia como opcional y la ausencia no marca incompleto el detalle por pedido. |
| `E03-OQ-10` | **Roles web:** supervisor captura mostrador, administra teléfonos (emparejar/revocar) y corrige tripulación; supervisor y dueño consultan evidencia en solo lectura incluida firma y foto; vendedor y administrador rechazados; dueño sin acciones de escritura; operador solo app por dispositivo, sin rol web. |
| `E03-OQ-11` | **Plataforma y distribución:** React Native + Expo vigente al abrir `E03`, Android, distribución interna por APK/EAS o sideload controlado por la empresa con actualización dirigida; versiones exactas de React Native y Expo las fija el arquitecto al abrir la épica. |

**Estado de compuertas y dependencias (no son preguntas de producto abiertas):**

- **Diseño de arquitectura y contrato de `E03`** — cumplido: `arch-epic-entrega-firmada` v1.1.0 y `contract.yaml` v1.1.0 (`AD-83`..`AD-93`) fijaron versiones, módulos, tablas, migraciones, endpoints, cola local, credencial, reloj, idempotencia y costuras; implementado y verificado en las cinco historias.
- **Diseño UX de épica** — cumplido: `ux-epic-entrega-firmada` v1.1.0 y `EXPERIENCE.md` con mockups; queda la pasada de reconciliación de textos y ejemplos en el ticket de backlog de UX/PRD de `E03`.
- **Costura aditiva con `E02`** — la publicación del viaje y la corrección de tripulación de viaje cerrado antes de congelar ya existen y se implementaron en `E03`; falta anotar la extensión aditiva en el contrato/diseño de `E02` (`PATCH /crew` cerrado con `reason` y `TRIP_VERDICT_FROZEN`), a cargo del arquitecto.
- **Costura aditiva con `E05`** — cumplida: el endpoint de sincronización de `E03` llama al normalizador compartido y la señal de cierre sugerido se integra con `cierre_sugerido` sin cerrar el viaje ni escribir `close_source`/`closed_by`/`closed_at`; `E05` conserva `telemetry_points`, alertas y veredicto.
- **Ruta positiva de `E08-REQ-26`** — pendiente en el ticket `_bmad-output/backlog/story-adoptar-evidencia-de-e03-en-e08.md`; el contrato de `E03` y la vista `delivery_event_analysis_v` ya existen, y `E03` no bloquea a `E08` ni `E08` a `E03`. No se reabre la compuerta FMC130/`E07` ni el alcance de `E07`.
- **Sincronización de la espina y del contrato de `E02`** — dueño: arquitecto; el PRD de la iniciativa ya incorporó los deltas de [Changes to the parent](#changes-to-the-parent) el 2026-12-25 (`v1.8.0`), incluida la retirada de `OQ-6` y la entrada de `E03`; quedan pendientes la espina, la extensión aditiva del contrato/diseño de `E02` y la pasada de UX de `E03` en el ticket de reconciliación.
- **Definición técnica de distribución Android** — el producto eligió APK interno/EAS o sideload controlado por la empresa y la decisión quedó en el ADR de stack móvil; la política de actualización queda como operación.

## Notes

- **Revisión 2026-12-26 — `E03-REQ-87`:** se reconcilió con la pantalla de mostrador aceptada el 2026-12-25: en mostrador los campos de recepción (nombre de quien recibe, rol o parentesco, nota y nota de faltantes) no se capturan por separado y quedan nulos; la consulta los muestra con la leyenda «No capturado por separado · ver documento firmado» y remite al documento firmado. La captura de esos campos aplica a la firma en campo. La numeración `E03-REQ-01`..`E03-REQ-104` y las demás cláusulas de requisitos no cambian.
- **Aceptación 2026-12-25:** `E03` quedó cerrada en `done` con retrospectiva `accepted-with-open-items` (`criteria: declared`, confirmada por el dueño; [retrospectiva](../epic-entrega-firmada-retrospective.md)), las cinco historias `E03-S1`..`E03-S5` en `done` y `tickets.py trace` en `clean: true`. Los deltas de [Changes to the parent](#changes-to-the-parent) se sincronizaron en el PRD de la iniciativa el 2026-12-25; los pendientes abiertos viven en los tickets de `_bmad-output/backlog/` y en la espina/contrato de `E02` a cargo del arquitecto.
