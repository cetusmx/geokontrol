---
type: story
title: "Partir MonitoreoPage.tsx en paneles"
refined: true
hitl: false
risk: medium
okrs: []
invariants: []
context:
  - "apps/web/src/pages/MonitoreoPage.tsx"
  - "_bmad-output/initiative-geokontrol/ux-system-geokontrol/DESIGN.md"
  - "_bmad-output/initiative-geokontrol/ux-system-geokontrol/EXPERIENCE.md"
after: []
---

# Partir MonitoreoPage.tsx en paneles

## Description

`apps/web/src/pages/MonitoreoPage.tsx` tiene 1,562 líneas y un solo componente con 51 hooks. Esta parte extrae la tabla de unidades, el mapa, la jornada y las alertas a componentes propios, sin cambiar lo que el usuario ve ni cómo se comporta.

## Requirements

- **REQ-01 — Paneles propios:** WHEN se lee `apps/web/src/pages/`, la tabla de unidades, el mapa, la jornada y la lista de alertas shall vivir en componentes separados bajo `pages/monitoreo/` (por ejemplo `UnidadesTabla.tsx`, `UnidadesMapa.tsx`, `JornadaPanel.tsx`, `AlertasPanel.tsx`), cada uno de **400 líneas o menos**.
- **REQ-02 — Página delgada:** `MonitoreoPage.tsx` shall quedar con **500 líneas o menos**, como compositor del flujo SSE y del estado compartido.
- **REQ-03 — Interfaz idéntica:** textos, estilos, paleta, jerarquía, estados de carga, vacío y error, y comportamiento (selección de unidad, radio de 40/60, relectura por flujo, relectura de jornada al cambiar estado, tarjeta viva, acciones de alerta según rol) shall quedar iguales; se respetan `DESIGN.md` y `EXPERIENCE.md`.
- **REQ-04 — Pruebas intactas:** `monitoreo.test.tsx` y `mapa-vivo.test.ts` pasan sin reescribir sus aserciones; el conteo de pruebas web no baja de 196.

## Invariants & Boundaries

- Binding invariants: ninguna nueva; se conserva `INV-15` (sin datos de otra empresa) y las reglas de rol ya implementadas.
- Must not change: el hook `useTelemetryStream`, las rutas del API que consume la pantalla, ni el comportamiento de las acciones (`Cerrar viaje`, `Excluir`, `Atender`, `Falso positivo`) por rol.
- Must not change: dependencias nuevas, `DESIGN.md` ni `EXPERIENCE.md`.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| REQ-01 | Tamaño de cada panel | Todos ≤ 400 líneas | Conteo de líneas |
| REQ-02 | Tamaño de `MonitoreoPage.tsx` | ≤ 500 líneas | Conteo de líneas |
| REQ-03 | Revisión de la pantalla y del diff | Sin cambios de texto, clase ni comportamiento | `git diff` de `apps/web/src` + pruebas de componente |
| REQ-04 | Suite web | `web` ≥ 196 pruebas en verde y `typecheck` limpio | `pnpm --filter @geokontrol/web test` |

Verify: la pantalla se ve y se comporta igual, la página queda en 500 líneas o menos y los paneles en 400 o menos, con la suite web en verde y sin aserciones reescritas.

## References

- source — `_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/epic-seguimiento-en-vivo-retrospective.md`, H-11
- code — `apps/web/src/pages/MonitoreoPage.tsx` (1,562 líneas al abrir el ticket), `apps/web/test/monitoreo.test.tsx`, `apps/web/test/mapa-vivo.test.ts`
- design — `_bmad-output/initiative-geokontrol/ux-system-geokontrol/DESIGN.md` y `EXPERIENCE.md`

## Notes

- Parte 4 de las seis del refactor dividido. Independiente de las demás; la única de interfaz.
- Sin navegador en este entorno: la garantía es la suite de componentes y el diff de textos y clases.
- No aproveches para rediseñar `/monitoreo` ni para aplicar el diseño de épica que no existe: eso está fuera de este ticket.

- Decision: 2026-12-14 — cerrado en `done`. Verificación propia: `MonitoreoPage.tsx` 235 líneas y doce archivos en `pages/monitoreo/` de 21 a 228 (todos ≤ 400); 31 `data-testid` antes y 31 después, ninguno falta; `@geokontrol/web` 196/196 a las 15:24 y `typecheck` limpio. El build no había commiteado sus cambios: se commitearon al cerrar. Diferidos: aplicar el diseño de épica de `/monitoreo` cuando exista y partir `monitoreo.test.tsx`.
