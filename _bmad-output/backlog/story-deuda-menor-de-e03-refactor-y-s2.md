---
type: story
title: "Deuda menor de E03: refactor de módulos grandes y deuda S2 de la app"
refined: true
hitl: false
risk: medium
okrs: []
invariants: []
context:
  - "_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/epic-entrega-firmada-retrospective.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/arch-epic-entrega-firmada/contract.yaml"
  - "apps/mobile/src/components/MobileApp.tsx"
  - "apps/mobile/src/components/SignaturePad.tsx"
  - "apps/mobile/src/logic/sync.ts"
  - "apps/mobile/src/storage/localDb.ts"
  - "apps/api/src/mobile/devices.ts"
  - "apps/api/src/mobile/close-signals.ts"
  - "apps/api/src/mobile/points.ts"
  - "apps/api/src/mobile/discards.ts"
  - "apps/api/src/deliveries/events.ts"
  - "apps/api/src/deliveries/evidence.ts"
  - "apps/web/src/pages/entregas/TelefonosPanel.tsx"
  - "apps/web/src/pages/entregas/EvidencePanel.tsx"
after: []
---

# Deuda menor de E03: refactor de módulos grandes y deuda S2 de la app

## Description

Paga la deuda menor de E03: conserva la trazabilidad de planes limpia, parte los módulos grandes de móvil, API y web por responsabilidad, deduplica helpers de validación de API y resuelve la deuda S2 de la app -historial local de pedidos sincronizados y coalescing de `SignaturePad`- sin cambiar contratos ni comportamiento.

## Requirements

- **REQ-01 - Trazabilidad limpia:** `tickets.py trace` de E03 shall conservarse en `clean: true` sin cambiar el alcance de los planes.
- **REQ-02 - Módulos móviles partidos:** `MobileApp.tsx` y `logic/sync.ts` shall separarse por pantalla, efecto, cola, lote y transporte.
- **REQ-03 - Módulos API y web partidos:** `devices.ts`, `evidence.ts`, `close-signals.ts`, `TelefonosPanel.tsx` y `EvidencePanel.tsx` shall separarse por responsabilidad.
- **REQ-04 - Helpers compartidos de API:** `invalidBatch`, `toIso`, `toDateOnly` y la validación de rango de fechas shall vivir en helpers compartidos sin copias.
- **REQ-05 - Sin cambio funcional:** El refactor shall conservar rutas, DTOs, errores, textos y comportamiento observable.
- **REQ-06 - Historial local de pedidos:** La app shall evitar que un pedido sincronizado vuelva a mostrar "Sin evento de entrega" tras reiniciar.
- **REQ-07 - Trazo táctil agrupado:** `SignaturePad` shall agrupar movimientos táctiles para reducir re-renderizados sin cambiar el trazo guardado.
- **REQ-08 - Pruebas conservadas:** Las suites existentes de API, web y móvil shall pasar sin reescribir aserciones funcionales salvo las nuevas de historial y trazo.

## Invariants & Boundaries

- Binding invariants: ninguno nuevo; se conservan los contratos de E03 y la estructura de la cola local y la evidencia.
- Must not change: rutas, DTOs, códigos de error, textos visibles, contratos ni migraciones.
- Must not change: la lógica de sincronización, deduplicación, descarte ni la captura de firma guardada.
- Fuera de este ticket: nuevos refactors de módulos de otras épicas y el endurecimiento de mostrador.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| REQ-01 | `tickets.py trace epic-entrega-firmada` tras el cambio | Reporte con `clean: true`, cobertura 104/104 y planes sin cambios de alcance | `tickets.py trace` |
| REQ-02, REQ-03, REQ-04 | Inventario de módulos y revisión de imports | Módulos separados por responsabilidad y helpers únicos sin copias locales | Revisión de estructura + `pnpm -r typecheck` |
| REQ-05, REQ-08 | Suites existentes de API, web y móvil | Todas las pruebas funcionales pasan sin cambios de contrato ni de comportamiento | `pnpm --filter @geokontrol/api test` + web + mobile |
| REQ-06 | Pedido sincronizado y reinicio lógico de la app en prueba | El pedido sigue mostrando su evento y no vuelve a "Sin evento de entrega" | Test móvil con SQLite simulado |
| REQ-07 | Serie de movimientos táctiles en `SignaturePad` | Menos re-renderizados y el trazo guardado es equivalente al anterior | Test de componente móvil |

Verify: los módulos grandes quedan partidos y deduplicados sin cambio funcional, la trazabilidad de E03 sigue limpia y la app conserva el estado de entrega tras reiniciar con `SignaturePad` agrupado.

## References

- source - `_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/epic-entrega-firmada-retrospective.md`, acciones 9, 10 y 11 (H-06, H-09, H-10, H-11, H-18)
- contract - `_bmad-output/initiative-geokontrol/tickets/epic-entrega-firmada/arch-epic-entrega-firmada/contract.yaml`
- evidence - `_bmad-output/initiative-geokontrol/deferred-work.md`, entrada de E03-S2 sobre historial local y `SignaturePad`

## Notes

- Owner: Sofía/desarrollo.
- La parte de metadatos de planes de E03 (acción 9) quedó corregida en el cierre de la épica del 2026-12-25; este ticket conserva el chequeo de trazabilidad limpia como red de seguridad.
- No fijar techos de líneas por archivo; la separación es por responsabilidad y sin mezclar cambios funcionales con el refactor.
- Decision: 2026-12-26 - construido en `built` (no `done`) sobre `91e702e8851ada598e7ea20a95b65dfab0dabbb3`; refactor puro, REQ-06 y REQ-07 quedaron en commits separados. Verificado con `tickets.py trace` limpio 104/104, `pnpm -r typecheck`, `pnpm build`, suites unitarias verdes (core 68, telemetry 205, analysis 19, fuel 18, worker 117, mobile 64, web 343 aislada) y API 551/551 + 1 suite condicional omitida contra PostgreSQL 18 desechable en 55432 con ciclo de 40 migraciones; sin migraciones PostgreSQL nuevas ni cambios de contrato y sin tocar la compuerta FMC130/E08. Los diferidos S2 de historial local y `SignaturePad` se marcan resueltos en `deferred-work.md`. Revisión `bmad-review` 2026-12-26 con parches críticos aplicados en historial local (presupuesto, poda/filtro por viaje, DDL idempotente, tolerancia a error de proyección), layout de hoja y limpieza de `SignaturePad` en `readOnly`, con pruebas nuevas de montaje de `MobileApp`, tope de 2000 puntos y fallback `setTimeout`.
- Decision: 2026-12-26 - cerrado en `done` sobre `5d2d2e5`. Verificación de esta corrida (21:16–21:25 locales): `tickets.py trace epic-entrega-firmada` con `clean: true`, 104/104, sin `missing_ids`/`missing_context` ni cambios de alcance; `pnpm -r typecheck` limpio, `pnpm build` OK, suites unitarias verdes (`core` 68/68, `telemetry` 205/205, `analysis` 19/19, `fuel` 18/18, `worker` 117/117, `mobile` 67/67, `web` 343/343) y suite completa de API 551/551 (+ 1 suite condicional omitida del fixture real E08) contra PostgreSQL 18 desechable NUEVO en el puerto 55432 con ciclo de 40 migraciones. Se revisaron partición por responsabilidad de móvil/API/web, helpers únicos `shared/time.ts` y `shared/validation.ts` sin copias locales en E03, historial local de pedidos sincronizados con migración SQLite v4 y aislamiento por viaje/fuera de presupuesto, coalescing de `SignaturePad` con trazo equivalente y límites preservados, y ausencia de cambios funcionales/contractuales, migraciones PostgreSQL nuevas o toques a E02/E04/E05/E07/E08/compuerta FMC130. Diferidos S2 resueltos en `deferred-work.md`.
