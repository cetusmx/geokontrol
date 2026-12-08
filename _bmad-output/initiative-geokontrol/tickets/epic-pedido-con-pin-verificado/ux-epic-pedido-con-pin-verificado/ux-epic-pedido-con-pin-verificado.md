---
title: "E01: Pedido con pin verificado — Epic UX Design"
template: ux-epic
label: "Epic UX Design"
version: 1.1.0
category: ux-product
status: final
created: "2026-12-07"
updated: "2026-12-07"
sources:
  - "_bmad-output/initiative-geokontrol/tickets/epic-pedido-con-pin-verificado/epic-pedido-con-pin-verificado.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-pedido-con-pin-verificado/prd-epic-pedido-con-pin-verificado/prd-epic-pedido-con-pin-verificado.md"
  - "_bmad-output/initiative-geokontrol/ux-system-geokontrol/ux-system-geokontrol.md"
  - "_bmad-output/initiative-geokontrol/ux-system-geokontrol/DESIGN.md"
  - "_bmad-output/initiative-geokontrol/ux-system-geokontrol/EXPERIENCE.md"
  - "_bmad-output/initiative-geokontrol/arch-spine-geokontrol/arch-spine-geokontrol.md"
---

# E01: Pedido con pin verificado — Epic UX Design

## Table of Contents

- [Context and inherited system](#context-and-inherited-system) — herencia de `DESIGN.md`, alcance de historias y patrón estándar de autenticación
- [Screens and IA](#screens-and-ia) — rutas, proporciones y cobertura 100% de `E01-REQ-01`..`22` (incluyendo alcance no visual)
- [Flows and journeys](#flows-and-journeys) — resumen de `E01-UJ-1`..`5` enlazado a `EXPERIENCE.md#key-flows`
- [States and edge cases](#states-and-edge-cases) — resumen de matriz de estados y storyboards enlazado a `EXPERIENCE.md#state-patterns`
- [Component and visual deltas](#component-and-visual-deltas) — deltas de comportamiento sobre componentes heredados (`EXPERIENCE.md#component-patterns`)
- [Microcopy and accessibility](#microcopy-and-accessibility) — tono operativo, foco de teclado y legibilidad (`EXPERIENCE.md#microcopy-and-accessibility`)
- [Mockups and visual references](#mockups-and-visual-references) — prototipos HTML promovidos y descartes de exploración
- [System impact and deferred](#system-impact-and-deferred) — impacto en `EXPERIENCE.md` padre para la barra lateral del administrador
- [Open questions](#open-questions) — estado de cierre sin bloqueos para `E01-S1`..`E01-S4`

## Context and inherited system

- **Documentos rectores:** [Ticket E01](../epic-pedido-con-pin-verificado.md) · [PRD de E01](../prd-epic-pedido-con-pin-verificado/prd-epic-pedido-con-pin-verificado.md) · [Sistema UX padre](../../../ux-system-geokontrol/ux-system-geokontrol.md) · [Espina de arquitectura](../../../arch-spine-geokontrol/arch-spine-geokontrol.md).
- **Contrato de experiencia de la épica:** [EXPERIENCE.md](EXPERIENCE.md) (fuente canónica para historias y construcción).
- **Herencia visual (`DESIGN.md` omitido):** Esta épica hereda en solo lectura la paleta **Cartografía Táctica** (Modo Día y Noche), tipografía `tabular-nums`, bordes `1px` y componentes de [DESIGN.md](../../../ux-system-geokontrol/DESIGN.md). No introduce tokens visuales nuevos.
- **Patrón de autenticación:** Login limpio sin menús de producto y puerta bloqueante de cambio obligatorio de contraseña temporal (`must_change_password`) siguiendo patrón estándar (`AD-14`).

## Screens and IA

Superficies definidas en [EXPERIENCE.md#information-architecture](EXPERIENCE.md#information-architecture):

| Superficie | Llegada | Propósito | Requisitos cubiertos |
|---|---|---|---|
| **Iniciar sesión** (`/login`) | Entrada pública / sesión cerrada | Autenticación por `username` y contraseña con cookie `HttpOnly` | `E01-REQ-16` |
| **Cambio obligatorio de contraseña** (`/cambiar-clave`) | Login con clave temporal | Reemplazo forzado antes de abrir la app del rol | `E01-REQ-21` |
| **Mostrador: Capturar pedido** (`/mostrador`) | Inicio de `vendedor` (`40/60`, pestaña 1) | Captura 8 campos, autocompletado, pin previo, entrega conjunta y OSRM | `E01-REQ-01`..`10`, `E01-REQ-22` |
| **Mostrador: Pedidos del día** (`/mostrador`) | Pestaña 2 del panel `40%` | Búsqueda, edición en `capturado`, bloqueo asignado y cancelación | `E01-REQ-11`..`15`, `E01-REQ-22` |
| **Consola admin: Cuentas y roles** (`/admin/cuentas`) | Inicio de `administrador` (sidebar `205px`) | Alta, cambio de rol, baja con revocación, resguardo último admin y clave temporal | `E01-REQ-17`, `E01-REQ-19`..`21` |
| **Consola admin: Empresa y centro** (`/admin/empresa`) | Sidebar `205px` de `administrador` | Datos de empresa (`AD-1`) y pin oficial del centro de distribución | `E01-REQ-18` |

- **Requisitos no visuales:** El sembrado inicial del primer `administrador` por CLI en `infra/` (`E01-REQ-19`), la bitácora persistente de fallos OSRM (`E01-REQ-22`) y los tiempos técnicos de expiración de cookie (`E01-REQ-16`) se atienden en backend/CLI según `E01-S1`, `E01-S2` y la [Espina de arquitectura](../../../arch-spine-geokontrol/arch-spine-geokontrol.md).

## Flows and journeys

Todos los recorridos detallados con protagonista, pasos, clímax y ramas de fallo viven en [EXPERIENCE.md#key-flows](EXPERIENCE.md#key-flows):

- `E01-UJ-1`: Captura del pedido, autocompletado de clientes, ajuste de pin previo sin tocar históricos (`INV-12`) y primer ETA por backend (`INV-11`, `INV-13`, `E01-REQ-01`..`07`, `E01-REQ-22`).
- `E01-UJ-2`: Detección de pedido activo del cliente en el mismo día, vínculo de entrega conjunta en mismo domicilio y separación automática en domicilio distinto (`E01-REQ-08`..`10`).
- `E01-UJ-3 & E01-UJ-4`: Edición permitida en `capturado` con ubicación bloqueada, bloqueo total en `asignado` (`E02`), cancelación directa (`cancelado`) y solicitud al supervisor (`cancelación solicitada`) (`E01-REQ-11`..`15`).
- `E01-UJ-5`: Configuración de empresa (`AD-1`), fijación del centro de distribución para OSRM y gestión de cuentas con revocación inmediata y resguardo del último administrador activo (`E01-REQ-16`..`21`).

## States and edge cases

Matriz completa y storyboards `K0 -> K1 -> K2` documentados en [EXPERIENCE.md#state-patterns](EXPERIENCE.md#state-patterns):

- **Autenticación:** credenciales inválidas/inactivas, sesión expirada o revocada, puerta `must_change_password`, error de política/confirmación y redirección por URL no autorizada.
- **Mostrador:** centro de distribución sin configurar (bloqueo total de validación), consulta OSRM en curso, `Ruta disponible`, `Fuera de cobertura`, `Ruteo no disponible`, entrega conjunta bloqueada por domicilio distinto, error de guardado conservando campos, lista del día vacía (`0`) y `detail-drawer` según `capturado` vs. `asignado`.
- **Administración:** rechazo de baja/cambio de rol al último `administrador` activo y aviso de impacto solo a futuro al mover el centro de distribución.

## Component and visual deltas

Sin tokens nuevos en `DESIGN.md`; los comportamientos específicos de `E01` sobre componentes heredados viven en [EXPERIENCE.md#component-patterns](EXPERIENCE.md#component-patterns):

- Pestañas fijas en el panel izquierdo `40%` del mostrador (`Capturar pedido | Pedidos del día`) con conteo en `{colors.muted}`.
- Selector de pines verificados del cliente bajo autocompletado y `pin-result-card` con las tres respuestas excluyentes de OSRM (`AD-12`).
- Campos bloqueados (`locked`) para domicilio y pin en `detail-drawer` tras guardar, y barra lateral colapsable de `{spacing.sidebar-width}` (`205px`) para el rol `Administrador`.

## Microcopy and accessibility

Reglas de redacción en español operativo directo, ejemplos Sí/No y pautas de teclado (`{colors.focus-ring}` de `2px`, `autocomplete` estándar en login/cambio de clave, `tabular-nums` y `{typography.mono}`) documentados en [EXPERIENCE.md#microcopy-and-accessibility](EXPERIENCE.md#microcopy-and-accessibility).

## Mockups and visual references

> En caso de conflicto entre los prototipos HTML y los contratos escritos, prevalecen [DESIGN.md](../../../ux-system-geokontrol/DESIGN.md) y [EXPERIENCE.md](EXPERIENCE.md).

Prototipos interactivos promovidos a `mockups/` (con Modo Día/Noche e interruptores de estado en vivo) y vinculados en [EXPERIENCE.md#visual-references](EXPERIENCE.md#visual-references):

- [login-cambio-password.html](mockups/login-cambio-password.html) — `/login` y puerta `/cambiar-clave` con sus estados de error y revocación.
- [vendedor-mostrador.html](mockups/vendedor-mostrador.html) — Mostrador `40/60` con pestañas fijas, pines previos, entrega conjunta, estados OSRM, edición/cancelación y modal único.
- [admin-consola.html](mockups/admin-consola.html) — Consola de administración con sidebar colapsable `205px`, tabla de cuentas, modales de alta/clave temporal, resguardo de último admin y mapa del centro de distribución.

Exploración descartada conservada en `.working/`: `vendedor-opciones.html` (comparativa que descartó la lista primero Opción B) y `admin-opciones.html` (comparativa que descartó pestañas superiores Opción A).

## System impact and deferred

- **Actualización pendiente en [EXPERIENCE.md padre](../../../ux-system-geokontrol/EXPERIENCE.md#information-architecture):** En la fila `Administrador` de la tabla de arquitectura de información, actualizar `"Barra superior compacta + ancho completo (sin mapa 40/60)"` a `"Barra lateral ocultable (205px) + ancho completo en cuentas y formulario/mapa en centro de distribución"`, reflejando la decisión aprobada para unificar navegación con `Supervisor` y `Dueño`.

## Open questions

Ninguna pregunta abierta bloquea las historias `E01-S1`..`E01-S4`.
