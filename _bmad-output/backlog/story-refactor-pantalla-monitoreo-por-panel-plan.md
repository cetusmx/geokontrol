---
title: 'Partir MonitoreoPage.tsx en paneles'
type: refactor
ticket: story-refactor-pantalla-monitoreo-por-panel
created: '2026-12-14'
status: done
baseline_revision: '6e7379374783a310d28491c742739841bc887e05'
route: full
route_source: auto
risk: medium
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
context:
  - 'apps/web/src/pages/MonitoreoPage.tsx'
  - '_bmad-output/initiative-geokontrol/ux-system-geokontrol/DESIGN.md'
  - '_bmad-output/initiative-geokontrol/ux-system-geokontrol/EXPERIENCE.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** REQ-01, REQ-02, REQ-03, REQ-04

**Problem:** `apps/web/src/pages/MonitoreoPage.tsx` tiene 1,562 líneas y un solo componente con 51 hooks que pinta tabla, mapa, jornada y alertas, de modo que cualquier cambio obliga a leer un archivo que mezcla cuatro superficies y su estado.

**Approach:** Extraer la tabla de unidades, el mapa, la jornada (con la tarjeta viva) y las alertas a componentes bajo `apps/web/src/pages/monitoreo/`, apoyados en módulos de etiquetas/detalle y hooks para el estado del flujo, dejando `MonitoreoPage.tsx` como compositor del SSE y del estado compartido, sin cambiar textos, clases, estilos ni comportamiento.

## Boundaries & Constraints

**Always:** conservar `INV-15` (sin datos de otra empresa) y las reglas de rol ya implementadas (`Atender`/`Falso positivo` solo supervisor); mover el marcado y los estilos tal cual, con los mismos textos visibles, clases, `data-testid`, estados de carga/vacío/error, proporción 40/60, selección de unidad, relectura por flujo, relectura de jornada al cambiar estado del viaje y tarjeta viva; conservar los exports que usan las pruebas (`MonitoreoPage`, `LIVE_REFRESH_MS` y constantes).

**Never:** tocar `useTelemetryStream` ni el contrato del flujo, las rutas del API que consume la pantalla, `pages/dispatch/PlanMap.tsx`, estilos globales, dependencias, `DESIGN.md` ni `EXPERIENCE.md`; no rediseñar `/monitoreo` ni agregar el diseño de épica inexistente; no reescribir aserciones de `monitoreo.test.tsx` ni de `mapa-vivo.test.ts`.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| REQ-01 | Tamaño de paneles | `apps/web/src/pages/monitoreo/` | Cada panel ≤ 400 líneas | Sin error |
| REQ-02 | Tamaño de la página | `apps/web/src/pages/MonitoreoPage.tsx` | ≤ 500 líneas, compositor del SSE y estado compartido | Sin error |
| REQ-03 | Paridad de interfaz | `git diff` de `apps/web/src` y pruebas de componente | Mismos textos, clases, estilos y comportamiento | Sin error |
| REQ-04 | Suite web | `pnpm --filter @geokontrol/web test` | ≥ 196 pruebas en verde sin aserciones reescritas | typecheck y build limpios |

</frozen-after-approval>

## Code Map

- `apps/web/src/pages/MonitoreoPage.tsx:1-1562` — fuente única: constantes 38-52; `alertDetail` y helpers 54-184; `UnitRow` 186-243; jornada y viaje 245-462; `TripLiveCard` 476-649; estado/efectos 664-1200; JSX 1202-1562.
- `apps/web/src/pages/dispatch/PlanMap.tsx:58-90` — contrato de props de `PlanMap`; no se toca.
- `apps/web/src/lib/telemetry-stream.ts:31-45` — estado del flujo (`TelemetryStreamState`) consumido por la página; no se toca.
- `apps/web/test/monitoreo.test.tsx:16` — importa `MonitoreoPage` y `LIVE_REFRESH_MS` desde `pages/MonitoreoPage.js`; conservar ambos exports.
- **Destino:** `monitoreo/constantes.ts`, `monitoreo/alertas-detalle.ts`, `monitoreo/jornada-detalle.ts`, `monitoreo/jornada-etiquetas.ts`, `monitoreo/UnidadesTabla.tsx`, `monitoreo/UnidadesMapa.tsx`, `monitoreo/JornadaPanel.tsx`, `monitoreo/ViajeVivoCard.tsx`, `monitoreo/AlertasPanel.tsx`, `monitoreo/useJornada.ts`, `monitoreo/useViajeVivo.ts`, `monitoreo/useAlertasEnVivo.ts`; `MonitoreoPage.tsx` queda como compositor.

## Tasks & Acceptance

**Execution:**
- [x] `apps/web/src/pages/monitoreo/constantes.ts` — mover `FLEET_RECONCILE_MS`, `LIVE_REFRESH_MS` y `LIVE_MAX_REFRESH_MS` con sus comentarios y reexportarlas desde `MonitoreoPage.tsx` — conserva el import de pruebas.
- [x] `apps/web/src/pages/monitoreo/alertas-detalle.ts`, `jornada-detalle.ts`, `jornada-etiquetas.ts` — mover etiquetas, tonos y helpers puros de alertas, jornada y viaje sin alterar textos ni reglas — evita duplicación entre paneles.
- [x] `apps/web/src/pages/monitoreo/UnidadesTabla.tsx` — mover tarjeta de resumen, tabla y filas de unidades con sus mismas clases y `data-testid` — tabla de unidades propia.
- [x] `apps/web/src/pages/monitoreo/UnidadesMapa.tsx` — mover sección del mapa, `PlanMap`, resolución de colores por tema, piernas, trayectoria partida y unidades vivas — encapsula la única superficie de mapa.
- [x] `apps/web/src/pages/monitoreo/JornadaPanel.tsx` y `ViajeVivoCard.tsx` — mover panel de jornada, línea de tiempo, lista de viajes y tarjeta viva con el mismo marcado — jornada y tarjeta en componentes propios.
- [x] `apps/web/src/pages/monitoreo/AlertasPanel.tsx` — mover lista, detalle, nota y acciones por rol — alertas en componente propio.
- [x] `apps/web/src/pages/monitoreo/useJornada.ts`, `useViajeVivo.ts`, `useAlertasEnVivo.ts` — mover el estado y los efectos de jornada, sondeo/detalle del vivo y sincronización/resolución de alertas, preservando dependencias y guardas — deja la página como compositor.
- [x] `apps/web/src/pages/MonitoreoPage.tsx` — componer flujo, flota, selección y paneles; conservar header, estado de sesión, franja SSE y layout 40/60 — página ≤ 500 líneas.
- [x] Verificar tamaños, diff de textos/clases, suite web, typecheck y build; dejar el ticket en `built` y registrar lo diferido en `deferred-work.md`.

**Acceptance Criteria:**
- REQ-01: WHEN se leen los paneles bajo `apps/web/src/pages/monitoreo/`, the system shall mostrarlos en componentes propios de 400 líneas o menos.
- REQ-02: WHEN se cuenta `apps/web/src/pages/MonitoreoPage.tsx`, the system shall mostrar 500 líneas o menos como compositor del flujo SSE y del estado compartido.
- REQ-03: WHEN se revisa el diff de `apps/web/src` y las pruebas de componente, the system shall no mostrar cambios de texto visible, clase ni comportamiento.
- REQ-04: WHEN se corre la suite web, the system shall pasar al menos 196 pruebas sin aserciones reescritas, con typecheck y build limpios.

## Implementation Notes

- Refactor mecánico completado el 2026-12-14. `MonitoreoPage.tsx`: 235 líneas (antes 1,562), compositor del SSE, reconciliación de flota, `fitToken`, unidad seleccionada y header; conserva las reexportaciones de `FLEET_RECONCILE_MS`, `LIVE_REFRESH_MS` y `LIVE_MAX_REFRESH_MS`.
- Paneles bajo `apps/web/src/pages/monitoreo/`: `UnidadesTabla.tsx` (175), `UnidadesMapa.tsx` (128), `JornadaPanel.tsx` (228), `ViajeVivoCard.tsx` (202) y `AlertasPanel.tsx` (133). Soporte: `alertas-detalle.ts` (105), `jornada-detalle.ts` (87), `jornada-etiquetas.ts` (45), `constantes.ts` (21), `useAlertasEnVivo.ts` (192), `useJornada.ts` (108) y `useViajeVivo.ts` (164). Todos ≤ 400 líneas.
- Paridad verificada contra `HEAD` (`6e73793`): el conjunto de tokens de clase nuevos es idéntico al original (0 faltantes, 0 extra) y todos los literales de texto visible se conservaron; solo cambiaron rutas de import. No se tocaron `useTelemetryStream`, rutas del API, `PlanMap`, estilos globales, dependencias, `DESIGN.md` ni `EXPERIENCE.md`.
- Verificación 2026-12-14: `pnpm --filter @geokontrol/web test` 196/196 en verde (8 archivos); `pnpm -r typecheck` y `pnpm build` limpios.
- Diferido en `_bmad-output/initiative-geokontrol/deferred-work.md`: diseño de épica de `/monitoreo` (rediseño fuera de alcance) y división de `apps/web/test/monitoreo.test.tsx`.

## Plan Change Log

## Review Triage Log

- Ronda 1 (lente quick, 2026-12-14): sin hallazgos.

## Design Notes

- **Marcado literal.** Cada panel copia el JSX original con sus textos, clases Tailwind, `data-testid`, etiquetas y atributos ARIA; la composición conserva el orden del DOM (tarjeta de flota → tabla → pista → jornada condicional → alertas → mapa) y el layout `40fr_60fr`.
- **Estado compartido.** `MonitoreoPage` conserva la flota reconciliada, `fitToken`, la unidad seleccionada y el flujo SSE; los hooks `useJornada`, `useViajeVivo` y `useAlertasEnVivo` encapsulan los efectos que antes vivían en el mismo componente, con las mismas dependencias, temporizadores, abortos y `refs`, y se llaman en el mismo orden relativo.
- **Mapa autocontenido.** `UnidadesMapa` conserva el observador de tema, `mapsFailed`, la clave de Google Maps, colores resueltos, piernas planeadas, trayectoria partida por huecos de quince minutos y marcadores vivos; `fitToken` y `journey` siguen viniendo de la página porque los comparten la tabla y la jornada.
- **Sin tocar `PlanMap`.** Se consume la misma prop `fitMode="intent"` y el mismo contrato, sin cambios en despacho.

## Verification

**Commands:**
- Conteo de líneas de `apps/web/src/pages/monitoreo/*` y `apps/web/src/pages/MonitoreoPage.tsx` — expected: paneles ≤ 400, página ≤ 500.
- `git diff` de `apps/web/src` — expected: mismos textos visibles, clases y `data-testid`; sin cambios de comportamiento.
- `pnpm --filter @geokontrol/web test` — expected: ≥ 196 pruebas en verde.
- `pnpm -r typecheck` y `pnpm build` — expected: sin errores.
