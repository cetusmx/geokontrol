---
type: story
title: "Endurecer mostrador y elegibles de E03"
refined: true
hitl: false
risk: high
okrs: []
invariants: [INV-8, INV-15, INV-16]
context:
  - "_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/epic-entrega-firmada-retrospective.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/arch-epic-entrega-firmada/contract.yaml"
  - "_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/arch-epic-entrega-firmada/arch-epic-entrega-firmada.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/ux-epic-entrega-firmada/EXPERIENCE.md"
  - "docs/decisions/adr-evento-de-entrega-append-only-y-evidencia-en-postgresql.md"
  - "infra/migrations/202612260002_delivery_evidence.sql"
  - "apps/api/src/deliveries/counter.ts"
  - "apps/api/src/deliveries/photo.ts"
  - "apps/api/src/deliveries/evidence.ts"
  - "apps/api/src/deliveries/routes.ts"
  - "apps/web/src/pages/entregas/CounterCapturePanel.tsx"
  - "apps/web/src/pages/entregas/EvidencePanel.tsx"
  - "apps/web/src/pages/entregas/EvidenceCard.tsx"
after: []
---

# Endurecer mostrador y elegibles de E03

## Description

Cierra los endurecimientos de mostrador y elegibilidad detectados en la revisión de E03-S4: política de fotos huérfanas, unicidad por SHA-256 e idempotencia de `POST /counter`, ventana y paginación de elegibles con agrupación por parada, serialización total de veredicto o cancelación concurrente con la captura, y validación estructural de imagen con pulido de red y UI. No cambia la inmutabilidad de la evidencia referenciada.

## Requirements

- **REQ-01 - Política de fotos huérfanas:** El sistema shall definir una política de fotos de mostrador huérfanas con estado pendiente, expiración o limpieza controlada.
- **REQ-02 - Inmutabilidad referenciada:** La limpieza shall conservar inmutables las fotos referenciadas por eventos de entrega guardados.
- **REQ-03 - Unicidad por SHA-256:** El sistema shall detectar la reutilización de la misma imagen por SHA-256 antes de crear otra fotografía.
- **REQ-04 - Idempotencia de captura:** WHEN una respuesta de `POST /counter` se pierde y el cliente reintenta, el sistema shall devolver el resultado previo sin duplicar eventos.
- **REQ-05 - Ventana y paginación de elegibles:** `GET /counter/eligible-trips` shall aceptar una ventana de fechas y paginación con límite y cursor.
- **REQ-06 - Datos por pedido:** `CounterEligibleOrder` shall incluir cliente, parada y secuencia del pedido.
- **REQ-07 - Agrupación por parada:** La pantalla de mostrador shall agrupar los pedidos cubiertos por parada.
- **REQ-08 - Serialización total:** El sistema shall serializar de forma total la inserción concurrente de un veredicto o una cancelación con la captura en mostrador.
- **REQ-09 - Lecturas por lote:** La captura en mostrador shall resolver pedidos y bloqueos en lote sin el bucle de `2N+1` consultas.
- **REQ-10 - Validación de imagen:** El sistema shall validar la estructura de la imagen más allá de la firma mágica dentro de los límites acordados.
- **REQ-11 - Red y UI de fotos:** La subida y captura shall aplicar timeout y abort, servir fotos con blob URL o miniaturas y refrescar elegibles tras un rechazo 409.
- **REQ-12 - Contrato y pruebas:** Los cambios de contrato shall actualizarse en `contract.yaml` y cubrirse con pruebas de API, integración y web.

## Invariants & Boundaries

- Binding invariants: `INV-8` (canal y tipo de evidencia), `INV-15` (aislamiento por empresa) e `INV-16` (evidencia inmutable).
- Must not change: la inmutabilidad de firmas, fotos y eventos guardados ni la regla de foto compartida por la misma captura.
- Must not change: la compuerta FMC130/E08, las reglas de veredicto de E05 ni el estado de los pedidos de E01/E02.
- Fuera de este ticket: la salida contractual para errores permanentes de cola y las decisiones de compuerta de cierre sugerido.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| REQ-01, REQ-02 | Foto subida sin captura completada y foto referenciada por un evento | La huérfana sigue la política definida sin afectar la foto referenciada, que permanece inmutable | Integración (PostgreSQL) + revisión de triggers |
| REQ-03, REQ-04 | Mismos bytes subidos dos veces y reintento tras respuesta perdida de `POST /counter` | Se detecta la huella SHA-256 y el reintento devuelve el resultado previo sin duplicar eventos | Test API + Integración (PostgreSQL) |
| REQ-05, REQ-06, REQ-07 | Listado de elegibles con ventana, cursor y pedidos de varias paradas | Respuesta paginada con cliente, parada y secuencia; la UI agrupa por parada | Test API + Test de componente web |
| REQ-08, REQ-09 | Captura concurrente con inserción de veredicto o cancelación y captura con varios pedidos | No hay captura que cruce el congelamiento o la cancelación; las consultas se resuelven por lote | Integración (PostgreSQL) con concurrencia real |
| REQ-10, REQ-11 | Imagen con firma mágica pero estructura inválida, subida lenta y rechazo 409 | Rechazo explícito, cancelación por timeout, foto servida por blob o miniatura y elegibles refrescados | Test API + Test de componente web |
| REQ-12 | Contrato y suites E03 | `contract.yaml` actualizado y suites de API, integración y web en verde | `pnpm -r typecheck` + suites focalizadas |

Verify: las fotos huérfanas tienen política, la misma imagen no se duplica por huella, la captura es idempotente y queda serializada contra veredicto o cancelación, y los elegibles se acotan y agrupan por parada.

## References

- source - `_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/epic-entrega-firmada-retrospective.md`, acción 4 (H-16, H-17)
- contract - `_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/arch-epic-entrega-firmada/contract.yaml`, mostrador, fotos y elegibles
- decision - `docs/decisions/adr-evento-de-entrega-append-only-y-evidencia-en-postgresql.md`, `AD-87`, `AD-88`, `AD-91` y `AD-92`
- evidence - `_bmad-output/initiative-geokontrol/deferred-work.md`, entradas de E03-S4 sobre huérfanas, SHA-256, elegibles, serialización y validación de imagen

## Notes

- Owner: Sofía/arquitecto, con soporte de desarrollo API y web.
- Check de alto riesgo: prueba de concurrencia real contra PostgreSQL que enfrente la captura con la inserción de un veredicto y con una cancelación, además de la verificación de inmutabilidad de la foto referenciada.
- Las decisiones que cambien DTOs o códigos de error deben reflejarse en `contract.yaml` antes de construir; no tocar migraciones aplicadas.
- Decision: 2026-12-26 - cerrado en `done` sobre `1f76b91`. Verificación de esta corrida (02:22–02:30 locales): `pnpm -r typecheck` limpio, `pnpm build` OK, suites unitarias verdes (`core` 65/65, `telemetry` 205/205, `analysis` 18/18, `fuel` 18/18, `worker` 117/117, `mobile` 51/51, web 341/341) y suite completa de API 540/540 (+ 1 suite condicional omitida del fixture real E08) contra PostgreSQL 18 desechable NUEVO en el puerto 55432, con ciclo de 39 migraciones down/up/down/up sobre base vacía tras hacer idempotente el down de `202612260006`. Se revisaron parser estructural JPEG/PNG/WebP y límites, SHA-256 con reused/409, fotos huérfanas con expiración/purga lógica e inmutabilidad de referenciadas, idempotencia `requestId` con replay/conflicto, locks ordenados y serialización con veredicto/cancelaciones, lecturas/inserciones por lote, elegibles con ventana/cursor/campos por parada y agrupación web, timeout/abort/blob URL y limpieza tras 409. Parches de revisión en `ce34b2b`/`bb4004b` y corrección de migración en `1f76b91`.
