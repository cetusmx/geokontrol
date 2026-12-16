---
title: "E09 — Administración de catálogos operativos: UX de épica"
template: ux-epic
label: "Epic UX Design"
version: 1.1.0
category: ux-product
status: final
created: "2026-12-10"
updated: "2026-12-15"
sources:
  - "../epic-catalogos-operativos.md"
  - "../tickets/tickets.toml"
  - "../../../ux-system-geokontrol/DESIGN.md"
  - "../../../ux-system-geokontrol/EXPERIENCE.md"
  - "../../epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/contract.yaml"
  - "../../epic-combustible/ux-epic-combustible/EXPERIENCE.md"
  - "../../epic-combustible/arch-epic-combustible/contract.yaml"
  - "../../epic-combustible/ux-epic-combustible/mockups/unidades-referencia.html"
  - "../../../../../infra/migrations/202612090001_dispatch_catalogs.sql"
  - "../../../../../apps/web/src/pages/AdminUsersPage.tsx"
  - "../../../../../apps/web/src/pages/AdminCompanyPage.tsx"
  - "../../../../../apps/web/src/components/AdminLayout.tsx"
  - "EXPERIENCE.md"
  - "mockups/catalogos-1.html"
  - ".working/wireframe-catalogos-1.html"
---

# E09 — Administración de catálogos operativos: UX de épica

> Contrato de pantalla de la épica. El detalle vinculante vive en [EXPERIENCE.md](EXPERIENCE.md) y las piezas visuales en el [mockup estilizado](mockups/catalogos-1.html). En caso de conflicto prevalecen el `DESIGN.md` del sistema y el `EXPERIENCE.md` de la épica.

## Table of Contents

- [Context and inherited system](#context-and-inherited-system) — épica, sistema heredado y patrones de código reutilizados
- [Screens and IA](#screens-and-ia) — una pantalla con seis pestañas que son rutas
- [Flows and journeys](#flows-and-journeys) — alta, pin y parámetros
- [States and edge cases](#states-and-edge-cases) - estados, del vacío al 409, la referencia en L/100 km y el respaldo SVG
- [Component and visual deltas](#component-and-visual-deltas) — seis piezas de épica, cero tokens nuevos
- [Microcopy and accessibility](#microcopy-and-accessibility) — textos y recorrido por teclado
- [Mockups and visual references](#mockups-and-visual-references) — mockup estilizado y wireframe aprobado
- [System impact and deferred](#system-impact-and-deferred) — qué sube al sistema y qué espera
- [Open questions](#open-questions) — tres decisiones ajenas, ninguna bloqueante

## Context and inherited system

- **Épica:** [epic-catalogos-operativos.md](../epic-catalogos-operativos.md) (`E09`, `CAP-11`, `INV-15`, 25 requisitos) y su corte vigente en tres historias ([tickets.toml](../tickets/tickets.toml)): `9.1` unidades, operadores y ayudantes; `9.2` gasolineras y almacenes con pin y minutos de carga; `9.3` parámetros del despacho.
- **Sistema heredado (solo lectura):** [DESIGN.md](../../../ux-system-geokontrol/DESIGN.md) y [EXPERIENCE.md](../../../ux-system-geokontrol/EXPERIENCE.md) de `initiative-geokontrol`. Esta épica no copia tokens ni IA global: declara deltas y registra el ajuste de IA que el sistema necesita.
- **`DESIGN.md` local:** omitido. No hay tokens nuevos; la pantalla compone `card-surface`, `data-table`, `detail-drawer`, `status-pill`, `focus-ring` y la rejilla `42% / 58%` ya aprobada en `Empresa y centro`.
- **Hueco declarado:** el `EXPERIENCE.md` del sistema ubica al `Administrador` solo en cuentas, roles y datos de empresa. Esta épica abre la administración de catálogos y deja el ajuste anotado en [System impact](#system-impact-and-deferred).
- **Contrato técnico que manda:** grupo `catalogos` del [contract.yaml](../../epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/contract.yaml) (`DispatchCatalogs` y los cinco DTO de catálogo) y la migración [202612090001_dispatch_catalogs.sql](../../../../../infra/migrations/202612090001_dispatch_catalogs.sql): código único, placa y teléfono opcionales, `loading_minutes` `1..480` con `30` por defecto, parámetros `1..240` con `15` y `20` por defecto.
- **Código reutilizado:** [AdminUsersPage.tsx](../../../../../apps/web/src/pages/AdminUsersPage.tsx) aporta la tabla densa, la franja `ok`/`danger` y las acciones `Desactivar`/`Reactivar`; [AdminCompanyPage.tsx](../../../../../apps/web/src/pages/AdminCompanyPage.tsx) aporta el mapa con coordenadas enlazadas, el límite de error, `gm_authFailure` y el respaldo SVG clicable; [AdminLayout.tsx](../../../../../apps/web/src/components/AdminLayout.tsx) aporta la barra lateral y el `NavLink` activo.
- **Referencia de rendimiento de la unidad (alineada el 2026-12-15 con `E04`):** el alta y la edición de unidades llevan un campo **opcional** `Rendimiento de referencia (L/100 km)`, y la tabla la columna `Referencia (L/100 km)`. `E09` sigue administrando el catálogo; la semántica y los endpoints de la referencia son de `E04` (`AD-52`/`AD-53`, `E04-REQ-58`..`62`, `E04-REQ-66`..`68`, `GET /api/v1/admin/combustible/referencias` y `PUT /api/v1/admin/combustible/unidades/:id/referencia`). La pantalla del administrador habla solo en `L/100 km`, con los textos de [unidades-referencia.html](../../epic-combustible/ux-epic-combustible/mockups/unidades-referencia.html); `Combustible` (`E04`) es la que muestra `km/L`. Ver [Open questions](#open-questions).

## Screens and IA

- **Una pantalla, seis rutas.** `/admin/catalogos` redirige a `/admin/catalogos/unidades`; las pestañas son rutas hijas (`unidades`, `operadores`, `ayudantes`, `gasolineras`, `almacenes`, `parametros`). Recargar conserva la pestaña, atrás y adelante funcionan y cada pestaña se enlaza.
- **`Unidades` incluye la referencia de rendimiento opcional:** el alta y la edición suman `Rendimiento de referencia (L/100 km)` (rango `0.01..100.00`, hasta dos decimales; vacío = `sin referencia`) y la tabla la columna `Referencia (L/100 km)` con el valor o la píldora `sin referencia` y `Sin captura` cuando nunca se fijó; debajo del valor va el autor y hora del último cambio de referencia.
- **Entrada nueva** en la barra lateral de `AdminLayout`, debajo de `Empresa y centro`.
- **Anatomía fija:** título con subtítulo de alcance → tira de pestañas con conteos → una sola franja de resultado → panel con barra de conteo, tabla y formulario en línea.
- **Formulario en línea, nunca modal:** el alta abre un renglón sobre la tabla; la edición despliega `detail-drawer` bajo la fila. Solo un formulario abierto a la vez. `Gasolineras` y `Almacenes` meten una rejilla `42%` campos / `58%` mapa dentro del formulario.
- **Proporción:** las tres listas sin pin usan el ancho completo del administrador; las dos con pin mantienen la tabla a ancho completo y reservan `42/58` solo para el formulario abierto.

Contrato completo, superficie por superficie, en [EXPERIENCE.md#screens-and-surfaces](EXPERIENCE.md#screens-and-surfaces).

**Datos que la pantalla exige y el contrato de `E02` no entrega.** El grupo `catalogos` de `E02` solo expone lectura de filas activas para `supervisor` y `dueño`, y sus DTO no traen autor ni hora de cambio. Esta pantalla necesita, en los endpoints de administración de `E09`:

- Lectura de las cinco listas **con activas e inactivas** y los dos parámetros.
- `updatedAt` y el nombre de quien cambió cada fila, ya resuelto, no el `updatedBy` crudo.
- Escritura de alta, edición, desactivación y reactivación por lista, y guardado de los dos parámetros con su autor y hora.
- La referencia de rendimiento de la unidad, nullable, en `L/100 km` (`fuelReferenceL100km`, rango `0.01..100.00`, hasta dos decimales) y su auditoría (`updatedByName · updatedAt`), mediante los endpoints propios de `E04` (`GET /api/v1/admin/combustible/referencias` y `PUT /api/v1/admin/combustible/unidades/:id/referencia`, solo `administrador`); `E09` administra el catálogo y `E04` la semántica y endpoints de la referencia.
- Respuestas de error legibles para `409 UNIT_CODE_TAKEN` y `400 VALIDATION_ERROR`, que son las dos que la franja traduce.

Dueño de confirmarlos: Winston al diseñar la épica técnica de `E09`. Si no llegan, la columna `Último cambio` y las filas inactivas no se pueden pintar y `9.1` no arranca. Anotado en [Open questions](#open-questions).

## Flows and journeys

| Recorrido | Protagonista y clímax | Fallos cubiertos |
|---|---|---|
| **UJ-1 — Alta de unidad y despacho** | El administrador crea `U-05`; la franja confirma, la fila aparece en su lugar del orden por código y el supervisor la ve en el armado sin reiniciar. Después desactiva, reactiva y cierra un viaje abierto que usa la fila inactiva | `409` de código repetido, fallo de red, pestaña cambiada con formulario sucio |
| **UJ-2 — Gasolinera y almacén con pin** | Marca el pin con clic o con lat/lng, guarda y el armado lo ofrece como parada; el almacén con `45` minutos suma carga | `400` sin pin, Google Maps caído (respaldo SVG), pin guardado fuera del centro por defecto |
| **UJ-3 — Parámetros del despacho** | Cambia el tiempo de servicio vigente (`15` por defecto) a `20` y el plazo de la reserva (`20` por defecto) a `30`; el siguiente viaje guardado usa el valor vigente y el pie muestra autor y hora | Valor fuera de `1..240`, fallo de red |

Paso a paso y clímax de cada recorrido en [EXPERIENCE.md#key-flows](EXPERIENCE.md#key-flows).

## States and edge cases

Veintidós estados resueltos en [EXPERIENCE.md#state-patterns](EXPERIENCE.md#state-patterns). Los que más peso tienen en el diseño:

| Estado | Decisión de diseño |
|---|---|
| **Lista vacía** | El vacío nombra la consecuencia en el despacho (`El supervisor no puede sumar ayudantes a un viaje hasta que exista al menos uno.`) y lleva al alta |
| **Fila inactiva** | Se queda mezclada en la tabla, atenuada, con `Reactivar` a la mano; no se esconde tras un filtro |
| **Código repetido** | Franja `danger` con el código culpable y marca bajo el campo; el formulario sigue abierto y conserva la placa |
| **Referencia opcional** | Vacío guarda `null` (`sin referencia`) y la celda muestra la píldora `sin referencia` con `Sin captura`; fuera de `0.01..100.00`, no numérico o con más de dos decimales se marca bajo el campo (`Captura un valor entre 0.01 y 100.00 L/100 km.` / `Usa hasta dos decimales.`) y en franja `danger` sin bloquear el resto del formulario; si falla la referencia tras crear la unidad, la unidad permanece creada y el formulario sigue abierto para reintentar |
| **Pin faltante** | El formulario envía y el `400` vuelve como `Falta el pin: marca el punto en el mapa.`; `Guardar` sigue disponible |
| **Cambios sin guardar** | Cambiar de pestaña con el formulario sucio no navega: pide un segundo clic. No se abre un modal de confirmación |
| **Mapa sin Google Maps** | Respaldo SVG con el mismo clic de captura y encuadre calculado sobre el pin de la fila |
| **Error al cargar / de red** | Franja `danger` con `Reintentar` y valores conservados; nunca se vacía lo capturado |

## Component and visual deltas

Siete piezas de épica, todas sobre tokens heredados:

- **`catalog-tabs`:** tira de pestañas con conteo por lista, borde inferior abierto en la activa y semántica de `tablist`.
- **`catalog-table`:** `data-table` con la columna `Último cambio` en las cinco listas, la columna `Referencia (L/100 km)` solo en unidades y `row-inactive` para las filas desactivadas.
- **`inline-form-row`:** alta sobre la tabla, con encabezados a la vista.
- **`fuel-reference-field` (antes `fuel-efficiency-field`):** campo numérico opcional `Rendimiento de referencia (L/100 km)` en el alta y la edición de unidades, con rango visible `De 0.01 a 100.00 L/100 km · hasta dos decimales.`, ayuda `Vacío = sin referencia: la comparación de sus tramos quedará incompleta.`, errores de rango/decimales, `Último cambio de referencia: r.ortega · 14 dic 10:32` o `Sin captura`, y textos de `unidades-referencia.html`. No aparece en las otras cuatro listas; la pantalla habla solo en `L/100 km` y no mezcla `km/L`.
- **`pin-capture-block`:** rejilla `42/58`, franja de pin con `Capturado`/`Pendiente` y encuadre sobre el pin de la fila.
- **`map-fallback-svg`:** cuadrícula, vialidades y pin desplazado por lat/lng, con clic activo y nota al pie.
- **`params-form`:** dos tarjetas con rango, valor vigente, efecto en el próximo viaje y pie de autor y hora.

Cero tokens nuevos: el `DESIGN.md` de la épica se omite y cualquier valor se lee de `{colors.*}`, `{typography.mono}` y `{spacing.touch-min}` del sistema.

## Microcopy and accessibility

- Los botones nombran el objeto (`Guardar unidad`, `Guardar gasolinera`, `Guardar almacén`, `Guardar parámetros`) y las acciones destructivas dicen `Desactivar`, nunca `Eliminar`.
- La franja nombra el registro afectado: `Almacén Bodega Norte actualizado: 45 minutos de carga.`
- Tabla de sí/no y textos de cada estado en [EXPERIENCE.md#microcopy](EXPERIENCE.md#microcopy).
- Teclado: flechas mueven el foco entre pestañas, `Enter` abre la fila, `Escape` cierra el formulario y devuelve el foco al disparador. La franja `ok` usa `role="status"`, la `danger` usa `role="alert"` y el error de campo se enlaza con `aria-describedby` y `aria-invalid`. Detalle en [EXPERIENCE.md#interaction-primitives-and-accessibility](EXPERIENCE.md#interaction-primitives-and-accessibility).

## Mockups and visual references

| Pieza | Qué muestra | Cómo se usa |
|---|---|---|
| [mockups/catalogos-1.html](mockups/catalogos-1.html) | Pantalla estilizada con Modo Día y Modo Noche: diez estados (filas, vacío, carga, alta, edición con `409`, gasolinera con pin, sin pin, almacén, parámetros, cambios sin guardar) | Referencia visual para `9.1`, `9.2` y `9.3`; cada estado trae su pie con los `E09-REQ` que cubre |
| [.working/wireframe-catalogos-1.html](.working/wireframe-catalogos-1.html) | Wireframe en gris aprobado antes de estilizar; previo al campo de rendimiento del 2026-12-11 | Registro de la estructura acordada; no es contrato |

El mockup no sustituye al contrato: si el prototipo y [EXPERIENCE.md](EXPERIENCE.md) discrepan, gana el `EXPERIENCE.md` de la épica y, sobre tokens, el `DESIGN.md` del sistema.

## System impact and deferred

**Para el `ux-system` (ajuste upstream, dueña Sally en la próxima pasada):**

- `EXPERIENCE.md#information-architecture`: la fila `Administrador` debe sumar `catálogos operativos (unidades, operadores, ayudantes, gasolineras, almacenes y parámetros del despacho)` junto a cuentas, roles y datos de empresa, y la entrada correspondiente en la navegación.
- `EXPERIENCE.md#information-architecture`: la fila `Administrador` dice `ancho completo (sin mapa 40/60)`; `AdminCompanyPage` ya usa una rejilla `42fr 58fr` y esta épica la reutiliza **dentro de un formulario en línea**. La regla necesita esa excepción escrita: mapa `42/58` permitido en un formulario, nunca como vista dividida permanente. Esto es una deriva ya existente en `E01`, no una invención de `E09`.

**Para el código compartido (`apps/web`, dueño dev):**

- El respaldo SVG del mapa ya está duplicado en `AdminCompanyPage`, `MostradorPage` y `DispatchPage`; `9.2` lo reutiliza, así que conviene extraer un `MapFallback` único en esa historia en lugar de una cuarta copia.
- `inline-form-row` y `catalog-tabs` son candidatos a patrón compartido de `/admin` si una épica futura repite la mecánica.

**Decisión cerrada el 2026-12-15:** la referencia de rendimiento de la unidad quedó en `L/100 km` en todos los documentos y mockups de `E09` (`EXPERIENCE.md` y `catalogos-1.html`), alineada con `E04` (`AD-52`/`AD-53`, `E04-REQ-58`..`62`, `66`..`68`) y con los textos de `unidades-referencia.html`; ya no hay campo aparcado en `km/L`.

**Diferido (fuera de `E09`):**

- Buscador y filtro por estado cuando una lista pase de ~50 filas.
- Paginación, orden por columna y exportación del catálogo.
- Historial completo de cambios: hoy solo se ve el último autor y hora.
- Alta, edición o desactivación en lote.

## Open questions

- **Endpoints de administración de `E09` (bloqueante para `9.1`).** La pantalla exige lectura de filas activas e inactivas, autor y hora resueltos, y escritura por lista; el contrato de `E02` solo trae lectura de activos para `supervisor` y `dueño`. Decisor: Winston al diseñar la épica técnica de `E09`. Condición de revisión: si el diseño técnico de la épica no incluye esos endpoints, la columna `Último cambio` y las filas inactivas salen del alcance de `9.1` y el requisito `E09-REQ-01` queda a medias.
- **Rendimiento de la unidad: requisito y columna — resuelta el 2026-12-15.** `E04` fijó la columna canónica `units.fuel_reference_l100km` (`NUMERIC(5,2)`, `0.01..100.00`, `NULL` = sin referencia) con auditoría propia y endpoints `administrador`; `E09` administra el catálogo y muestra la referencia en `L/100 km` con los textos de `unidades-referencia.html`, mientras `Combustible` (`E04`) muestra `km/L`. No queda campo aparcado ni pregunta abierta de UX por este tema.
- **¿El pin de gasolinera y almacén pasa por validación vial de OSRM como el pin de entrega?** Hoy no: `E09-REQ-13`/`REQ-14` solo exigen coordenadas y la migración no guarda validación. Decisor: Winston, si `E02` necesita garantía vial para paradas de combustible y almacén. Historia: `9.2`. No bloquea la interfaz.
- **¿Los parámetros del despacho necesitan historial visible además del último autor y hora?** Decisor: el dueño o John, si auditoría lo pide. Historia: `9.3`. No bloquea.
- **¿Cuántas filas tolera una lista sin buscador?** Es el disparador del diferido de búsqueda; lo decide Sofia al detallar `9.1` si el catálogo crece. No bloquea.
