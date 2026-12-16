---
type: story
title: "Cerrar los diferidos de UI de combustible"
refined: true
hitl: false
risk: low
okrs: []
invariants: []
context:
  - "_bmad-output/initiative-geokontrol/tickets/epic-combustible/epic-combustible-retrospective.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-combustible/ux-epic-combustible/EXPERIENCE.md"
  - "apps/web/src/pages/combustible/TramosPanel.tsx"
  - "apps/web/src/pages/combustible/CargasPanel.tsx"
  - "apps/web/src/pages/combustible/VistaGlobalPanel.tsx"
  - "apps/web/src/pages/combustible/LoadDetailDrawer.tsx"
  - "apps/web/src/pages/combustible/SegmentDetailDrawer.tsx"
after: []
---

# Cerrar los diferidos de UI de combustible

## Description

Cierra los pendientes de interfaz que la retrospectiva de E04 dejó diferidos: error y reintento al fallar el listado de unidades, enlace profundo a una carga, etiqueta de último tramo evaluado, nota de hueco partido y bloqueo preventivo de corrección sobre tramo firme.

## Requirements

- **REQ-01 — Error y reintento en selector de unidades:** El selector `Unidad` shall mostrar error con acción `Reintentar` cuando falle `GET /api/v1/fuel/units` en las tres pantallas.
- **REQ-02 — Enlace profundo de carga:** `/combustible/cargas?load=<id>` shall abrir el detalle de la carga y mostrar `La carga ya no está disponible.` ante `404 FUEL_LOAD_NOT_FOUND`.
- **REQ-03 — Último tramo evaluado:** La tabla `Por unidad` shall usar `Último tramo evaluado` con aviso de cerrado posterior sin calcular cuando corresponda.
- **REQ-04 — Hueco partido entre tramos:** El detalle de tramo shall indicar que un hueco partido lista la porción del intervalo completo y su distancia asignada.
- **REQ-05 — Bloqueo preventivo de tramo firme:** Al abrir `Corregir carga` con `segmentId`, la interfaz shall consultar el tramo y bloquear métricas si `isFrozen` es verdadero.
- **REQ-06 — Respaldo 409:** La interfaz shall conservar `409 FUEL_SEGMENT_FROZEN` como respaldo del bloqueo preventivo de tramo firme.
- **REQ-07 — Pruebas de componente:** Las pruebas web shall cubrir los estados y textos nuevos sin romper aserciones existentes válidas.

## Invariants & Boundaries

- Binding invariants: `INV-7`, `INV-9`, `INV-15`.
- Must not change: los contratos del API; la UI sigue sin convertir unidades ni recalcular comparaciones.
- Must not change: las acciones de escritura solo para `supervisor`; el dueño sigue en solo lectura y el administrador fuera de Combustible.
- Fuera de este ticket: la instantánea consistente del detalle y el endurecimiento de `overview` (ticket de backend aparte); este ticket solo consume los DTO actuales.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| REQ-01 | `GET /api/v1/fuel/units` responde error en las tres pantallas | El selector muestra error y `Reintentar`; al reintentar con éxito carga las unidades (incluidas inactivas) | Test de componente web |
| REQ-02 | URL `/combustible/cargas?load=<id>` con carga existente e inexistente | Abre el detalle de la carga; con 404 muestra `La carga ya no está disponible.` y permanece en la lista | Test de componente web |
| REQ-03 | Unidad cuyo último cerrado es anterior a un cerrado posterior `sin_calcular` | La celda muestra `Último tramo evaluado` y avisa del cerrado posterior sin calcular | Test de componente web |
| REQ-04 | Detalle de tramo con hueco partido por una llena | El texto distingue que es la porción del intervalo completo y muestra la distancia asignada | Test de componente web |
| REQ-05, REQ-06 | Carga con `segmentId` de tramo firme y otra con fallo del detalle | Con tramo firme bloquea métricas antes de enviar; si falla la consulta, el envío sigue protegido por `409` | Test de componente web |
| REQ-07 | Suite web completa de Combustible | Todos los casos pasan y `typecheck` limpio | `pnpm --filter @geokontrol/web test` + `pnpm -r typecheck` |

Verify: los tres selectores muestran error y reintento, el enlace profundo de carga funciona, la vista global distingue el último tramo evaluado, el detalle explica la porción de hueco y la corrección bloquea preventivamente un tramo firme.

## References

- source — `_bmad-output/initiative-geokontrol/tickets/epic-combustible/epic-combustible-retrospective.md`, acción 11 (H-16, H-17, H-18) y acción 9 parte UI
- design — `_bmad-output/initiative-geokontrol/tickets/epic-combustible/ux-epic-combustible/EXPERIENCE.md`, estados y enlaces profundos
- retrospective — H-03 sobre el bloqueo preventivo de tramo firme

## Notes

- Las pruebas existentes de `combustible-global.test.tsx`, `combustible-tramos.test.tsx` y `combustible.test.tsx` son la red de seguridad; añadir casos, no reescribir aserciones válidas.
- La etiqueta exacta `Último tramo evaluado` viene propuesta por la retrospectiva (H-17); si UX decide otra copia, actualizar el texto en la historia antes de construir.
- Decision: 2026-12-16 - cerrado en `done`. Verificación de esta corrida sobre `e372cee` (12:47–12:50 locales): `pnpm -r typecheck` limpio (12:47:39–12:50:20) y suite web completa 245/245 (12 archivos, 12:47:52–12:50:14). Se revisaron en código el error con `Reintentar` en los tres selectores de `/fuel/units` (incluidas inactivas y reintento sin respuestas fuera de orden), el enlace profundo `?load=<id>` con 404 exacto y lista vacía, la etiqueta `Último tramo evaluado` con aviso de cerrado posterior, la nota de hueco partido en el detalle y el bloqueo preventivo de tramo firme con `isFrozen` y `409` de respaldo; los tres hallazgos de la revisión quick quedaron parchados en `e372cee` y los diferidos de `deferred-work.md` actualizados.
