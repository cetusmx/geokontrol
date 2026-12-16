---
name: E09 — Administración de catálogos operativos
status: final
sources:
  - ../../../ux-system-geokontrol/DESIGN.md
  - ../../../ux-system-geokontrol/EXPERIENCE.md
  - ../epic-catalogos-operativos.md
  - ../tickets/tickets.toml
  - ../../epic-combustible/ux-epic-combustible/EXPERIENCE.md
  - ../../epic-combustible/arch-epic-combustible/contract.yaml
  - ../../epic-combustible/ux-epic-combustible/mockups/unidades-referencia.html
updated: "2026-12-15"
---

# E09 — Contrato de experiencia (`EXPERIENCE.md` de la épica)

> Hereda [DESIGN.md](../../../ux-system-geokontrol/DESIGN.md) y el [EXPERIENCE.md del sistema](../../../ux-system-geokontrol/EXPERIENCE.md) sin copiar tokens ni IA global. En caso de conflicto prevalecen el `DESIGN.md` del sistema y este documento. Referencias visuales: [mockup estilizado](mockups/catalogos-1.html) y [wireframe de trabajo](.working/wireframe-catalogos-1.html).

> **Decisión 2026-12-15 (alineación con `E04`):** `E09` sigue administrando el catálogo de unidades y muestra el campo de referencia en `Unidades`; la semántica de la referencia de rendimiento y sus endpoints son de `E04` (`GET /api/v1/admin/combustible/referencias`, `PUT /api/v1/admin/combustible/unidades/:id/referencia`, `AD-52`/`AD-53`). La pantalla del administrador captura, muestra y valida la referencia solo en **litros por 100 km (`L/100 km`)**, con los textos de [unidades-referencia.html](../../epic-combustible/ux-epic-combustible/mockups/unidades-referencia.html); `Combustible` (`E04`) es la única pantalla que muestra `km/L`.

## Screens and surfaces

- **Una pantalla, seis pestañas que son rutas.** `/admin/catalogos` redirige a `/admin/catalogos/unidades`. Las pestañas son `unidades`, `operadores`, `ayudantes`, `gasolineras`, `almacenes` y `parametros`. La pestaña activa se refleja en la URL.
- **Entrada nueva en la barra lateral** de `AdminLayout`, debajo de `Empresa y centro` (`Catálogos operativos`).
- **Anatomía fija de la página:** título con subtítulo de alcance → tira de pestañas con conteos → franja de resultado (`ok` o `danger`, nunca las dos) → panel de la pestaña: barra con conteo y botón `+ Nuevo…`, tabla y formulario en línea.
- **Las tres listas sin pin** ocupan el ancho completo del administrador. **Las dos listas con pin** mantienen la tabla a ancho completo y usan `42%` campos / `58%` mapa solo dentro del formulario abierto.

| Superficie | Ruta o disparador | Propósito | Requisitos |
|---|---|---|---|
| Pantalla de catálogos | `/admin/catalogos` | Contenedor, pestañas, franja de resultado | `E09-REQ-01`, `02` |
| `Unidades` | `/admin/catalogos/unidades` | Código único, placa opcional y referencia de rendimiento en `L/100 km` (semántica y endpoints de `E04`) | `E09-REQ-01`, `03`–`08`; `E04-REQ-58`–`62`, `66`–`68` |
| `Operadores` | `/admin/catalogos/operadores` | Nombre y teléfono opcional | `E09-REQ-09`, `10` |
| `Ayudantes` | `/admin/catalogos/ayudantes` | Solo nombre | `E09-REQ-11`, `12` |
| `Gasolineras` | `/admin/catalogos/gasolineras` | Nombre y pin obligatorio | `E09-REQ-13`, `14` |
| `Almacenes` | `/admin/catalogos/almacenes` | Nombre, pin y minutos de carga | `E09-REQ-15`–`18` |
| Bloque de pin | Dentro del formulario de gasolinera y almacén | Capturar lat/lng y ver el punto | `E09-REQ-13`–`17` |
| `Parámetros del despacho` | `/admin/catalogos/parametros` | Dos parámetros con rango | `E09-REQ-19`–`22` |

**No-UI:** `E09-REQ-02` (403), `E09-REQ-23` (lectura de activos), `E09-REQ-24` (visible al instante), `E09-REQ-25` (viaje abierto intacto), `E09-REQ-18` y `E09-REQ-22` (viajes guardados intactos y valor vigente) se resuelven en el backend y en el armado; la interfaz solo los comunica.

## Component patterns

- **Tira de pestañas (`catalog-tabs`):** una pestaña por lista más `Parámetros del despacho`. El conteo de cada lista es el **total de filas, activas e inactivas**; `Parámetros del despacho` no lleva conteo. Las cifras usan tabulares. La pestaña activa usa borde inferior abierto sobre `{colors.card}` y tinta `{colors.ink}`; las inactivas usan `{colors.ink-muted}`. Se comporta como `tablist`: flechas izquierda/derecha mueven el foco, `Enter` o `Espacio` abre.
- **Tabla de catálogo (`catalog-table`):** `data-table` con una fila por registro y estas columnas por lista: `Unidades` código, placa, rendimiento, estado, último cambio, acciones; `Operadores` nombre, teléfono, estado, último cambio, acciones; `Ayudantes` nombre, estado, último cambio, acciones; `Gasolineras` nombre, pin, estado, último cambio, acciones; `Almacenes` nombre, pin, minutos de carga, estado, último cambio, acciones. Códigos, placas y coordenadas usan `{typography.mono}`; minutos y conteos, `tabular-nums`. **Orden fijo:** `Unidades` por `code` ascendente y las demás listas por `name` ascendente, sin control de orden visible. Tras guardar, la fila queda resaltada en su lugar del orden, no al principio.
- **Referencia de rendimiento de la unidad (`fuel-reference-field`; antes `fuel-efficiency-field`, opcional):** `E09` administra el catálogo y muestra el campo en el alta en línea y el `detail-drawer` de edición de `Unidades`; la semántica y los endpoints de la referencia son de `E04` (`E04-REQ-58`..`E04-REQ-62`, `E04-REQ-66`..`E04-REQ-68`, `AD-52`/`AD-53`, `GET /api/v1/admin/combustible/referencias` y `PUT /api/v1/admin/combustible/unidades/:id/referencia`, rol `administrador` únicamente). Columna `Referencia (L/100 km)` en la tabla: valor con dos decimales (`12.35 L/100 km`) o píldora `sin referencia` (`warn`), y debajo el autor y hora del último cambio de referencia (`updatedByName · updatedAt`) o `Sin captura` si nunca se fijó. El campo visible se llama `Rendimiento de referencia (L/100 km)`, es opcional, numérico decimal (`inputmode="decimal"`, `tabular-nums`, sufijo `L/100 km`), con rango visible `De 0.01 a 100.00 L/100 km · hasta dos decimales.` y ayuda `Vacío = sin referencia: la comparación de sus tramos quedará incompleta.`; la cabecera del formulario muestra `Último cambio de referencia: r.ortega · 14 dic 10:32` o `Sin captura`. Vacío guarda `null` (`sin referencia`) y no bloquea el alta ni la edición; valor fuera de rango o no numérico se marca bajo el campo con `Captura un valor entre 0.01 y 100.00 L/100 km.`; más de dos decimales con `Usa hasta dos decimales.`; `400 VALIDATION_ERROR` con `fields.fuelReferenceL100km` repite el mensaje bajo el campo y en franja `danger`. Guardado: primero se guardan los campos de `E09` si cambiaron y luego se envía la referencia si cambió (en el alta, primero se crea la unidad y después se fija la referencia); si falla la referencia, la unidad queda guardada y el drawer sigue abierto para reintentar. Franja `ok` al actualizar: `Referencia de U-01 actualizada: 12.35 L/100 km. Las comparaciones nuevas usarán esta referencia; los tramos ya cerrados conservan la suya.`; al retirar: `Referencia de U-01 retirada: la unidad queda sin referencia y sus comparaciones de tramo serán incompletas hasta fijar una nueva.` La pantalla del administrador habla solo en **litros por 100 km (`L/100 km`)**; no muestra `km/L` en ningún campo, columna, ayuda ni mensaje y no pinta `referenceKmPerL` del DTO. `Combustible` (`E04`) es la pantalla que muestra `km/L`. El campo no aparece en operadores, ayudantes, gasolineras ni almacenes y solo el `administrador` lo ve y lo edita.
- **Celda de último cambio (`last-change-cell`):** muestra `usuario · dd mmm hh:mm` y nada más. Es la lectura visible de `E09-REQ-03` y `E09-REQ-21`; el formulario repite el dato en su cabecera.
- **Fila inactiva (`row-inactive`):** la fila se queda en la tabla, con tinta `{colors.ink-muted}`, `status-pill` `neutral` con borde discontinuo y la acción `Reactivar` en lugar de `Desactivar`. El estado no se esconde tras un filtro.
- **Alta en línea (`inline-form-row`):** el botón `+ Nuevo…` abre un renglón de formulario arriba de la tabla y conserva los encabezados a la vista. El foco entra al primer campo. `Escape` y `Cancelar` lo cierran sin guardar.
- **Edición en línea (`detail-drawer`):** la acción `Editar` resalta la fila (`{colors.muted}` y contorno `{colors.primary}`) y despliega el formulario debajo, con borde izquierdo de `4px` en `{colors.primary}`. Solo hay un formulario abierto por pantalla.
- **Bloque de pin (`pin-capture-block`):** rejilla `42fr 58fr` dentro del formulario. A la izquierda, nombre, latitud y longitud como campos editables por teclado y sincronizados con el mapa; a la derecha, el mapa con una franja superior que muestra el pin (`lat, lng` con seis decimales) y una píldora `Capturado` o `Pendiente`. Clic en el mapa y escritura en los campos se reflejan en las dos direcciones.
- **Encuadre del pin guardado:** al editar una fila con pin, el mapa se encuadra en ese pin, nunca en el centro de distribución. Es la diferencia con `Empresa y centro`, donde el pin es el centro.
- **Mapa de respaldo (`map-fallback-svg`):** se pinta cuando falta `VITE_GOOGLE_MAPS_API_KEY`, cuando `gm_authFailure` dispara o cuando el límite de error del mapa atrapa un fallo. Reutiliza la cuadrícula, las vialidades y el pin desplazado por lat/lng de `AdminCompanyPage`, con la escala calculada sobre el pin de la fila. El clic captura el pin igual que el mapa real y una nota al pie dice que es el respaldo.
- **Franja de resultado (`result-strip`):** una sola franja por pantalla, arriba del panel. `ok` usa los pares `ok-*` y `role="status"`; `danger` usa los pares `danger-*` y `role="alert"`. Cada guardado limpia la franja anterior antes de intentar.
- **Formulario de parámetros (`params-form`):** dos tarjetas con nombre, rango visible (`1 a 240 minutos`), valor vigente y hint de efecto. Pie con `Último cambio` y las acciones `Descartar` y `Guardar parámetros`.
- **Medidor de minutos:** el campo de minutos de carga muestra el rango `1 a 480` y el hint `Sin captura se guardan 30 minutos` (`E09-REQ-16`). El campo de parámetros muestra `1 a 240`.

## State patterns

| Estado | Superficie | Comportamiento del sistema |
|---|---|---|
| **Carga inicial** | Pantalla de catálogos | Pinta título y pestañas con `—` en el conteo, esqueletos por fila y el botón `+ Nuevo…` deshabilitado. La barra lateral sigue operable. |
| **Error al cargar** | Pantalla de catálogos | Franja `danger` con `No se pudieron cargar los catálogos.` y botón `Reintentar` dentro de la franja. La tabla no queda vacía: se conserva lo último mostrado si existía. |
| **Lista vacía** | Cualquier pestaña de lista | El conteo es `0` en la pestaña y en la barra del panel. El panel muestra `Sin <lista> en el catálogo.`, la consecuencia en el despacho y el botón `+ Dar de alta el primer <registro>`. |
| **Lista con filas** | Cualquier pestaña de lista | Tabla completa con activas e inactivas mezcladas. El conteo dice `N activas · M inactivas` cuando hay inactivas. |
| **Fila inactiva** | `Unidades`, `Operadores`, `Ayudantes`, `Gasolineras`, `Almacenes` | La fila queda atenuada con `Inactiva` y la acción `Reactivar`. Su edición sigue disponible. |
| **Alta abierta** | Cualquier pestaña de lista | Renglón de formulario sobre la tabla, foco en el primer campo, `Guardar` deshabilitado solo mientras la petición está en vuelo. |
| **Edición abierta** | Cualquier pestaña de lista | Fila resaltada y formulario debajo con los valores actuales y el `Último cambio` en la cabecera. |
| **Guardando** | Formularios y parámetros | Botón en `Guardando…`, campos de solo lectura, franja anterior limpia, resto de la pantalla operable. |
| **Guardado con éxito** | Alta | Franja `ok` con el nombre del registro, el conteo de la pestaña sube, la fila nueva queda resaltada en su lugar del orden y el formulario se cierra (`E09-REQ-24`). |
| **Guardado con éxito** | Desactivación | Franja `ok` con `Unidad U-01 desactivada: el armado deja de ofrecerla. Un viaje abierto que la usa sigue cerrable.` La fila se atenúa y cambia a `Reactivar` sin desaparecer (`E09-REQ-04`, `E09-REQ-25`). |
| **Guardado con éxito** | Edición y parámetros | Franja `ok`, la fila y la celda `Último cambio` se actualizan en el lugar, el formulario se cierra. |
| **Código repetido** | `Unidades` | Franja `danger` con `El código <X> ya existe en otra unidad.` y marca bajo el campo `Código`. Los demás valores se conservan y el formulario sigue abierto (`E09-REQ-06`). |
| **Pin faltante** | `Gasolineras`, `Almacenes` | El envío llega al backend y vuelve como `400`. Franja `danger` con `Falta el pin: marca el punto en el mapa.`, campos de coordenadas marcados y el nombre conservado (`E09-REQ-14`). |
| **Minutos fuera de rango** | `Almacenes`, `Parámetros` | Marca bajo el campo con el rango (`1 a 480` o `1 a 240`) y el valor sin corregir a la vista. |
| **Referencia sin capturar** | `Unidades` | El campo `Rendimiento de referencia (L/100 km)` queda vacío, el alta guarda igual y la celda muestra la píldora `sin referencia` con `Sin captura`; la edición permite fijarla después. Ayuda visible `Vacío = sin referencia: la comparación de sus tramos quedará incompleta.`. |
| **Referencia con valor** | `Unidades` | La celda muestra `12.35 L/100 km` con autor y hora del último cambio de referencia; el campo se abre con el valor actual y la cabecera `Último cambio de referencia: r.ortega · 14 dic 10:32`. |
| **Referencia fuera de rango o inválida** | `Unidades` | Cero, `120.00`, texto o valor fuera de `0.01..100.00` se marca bajo el campo con `Captura un valor entre 0.01 y 100.00 L/100 km.` y franja `danger` `No se guardó la referencia de U-01: revisa el campo.`; el resto del formulario se conserva. |
| **Referencia con decimales inválidos** | `Unidades` | `12.355` se marca bajo el campo con `Usa hasta dos decimales.`; no se envía. |
| **Referencia guardando / guardada** | `Unidades` | `Guardando…`; al guardar, franja `ok` con `Referencia de U-01 actualizada: 12.35 L/100 km. Las comparaciones nuevas usarán esta referencia; los tramos ya cerrados conservan la suya.`; la celda, el autor y la hora se actualizan en el lugar. |
| **Referencia retirada** | `Unidades` | Dejar el campo vacío y guardar envía `null`; franja `ok` `Referencia de U-01 retirada: la unidad queda sin referencia y sus comparaciones de tramo serán incompletas hasta fijar una nueva.`; la celda pasa a `sin referencia` con `Sin captura`. |
| **Referencia: error de red o fallo tras crear la unidad** | `Unidades` | Franja `danger` `No se guardó la referencia: el servicio no respondió.` y valor conservado. Si el alta de la unidad ya se guardó, la unidad permanece creada y el formulario sigue abierto para reintentar la referencia. |
| **Error de red o 5xx** | Todas las superficies | Franja `danger` con `No se guardó: el servicio no respondió.` y los valores conservados; se puede reintentar sin recapturar. |
| **Cambios sin guardar al cambiar de pestaña** | Tira de pestañas | El primer clic en otra pestaña no navega: muestra bajo el formulario `Cambios sin guardar. Pulsa otra vez la pestaña para descartarlos.` El segundo clic navega y descarta. |
| **Rol ajeno** | Navegación de `apps/web` | `Catálogos operativos` no aparece para otros roles; una URL directa redirige al inicio del rol (`E09-REQ-02`). |
| **Sesión vencida** | Todas las superficies | Hereda el comportamiento del sistema: redirección al inicio de sesión y retorno a la misma pestaña. |
| **Mapa sin Google Maps** | Bloque de pin | Se pinta el respaldo SVG, la captura por clic sigue activa y la nota al pie explica el respaldo. |
| **Celda de pin ilegible** | Tablas de `Gasolineras` y `Almacenes` | Si faltara el pin por datos viejos, la celda dice `Sin pin` y la fila marca `Pendiente` en la píldora; la edición exige capturarlo para guardar. |

## Key flows

### UJ-1 — El administrador da de alta una unidad y el despacho la ve

1. **Entrada:** el administrador abre `Catálogos operativos` desde la barra lateral. La pestaña `Unidades` carga con sus conteos.
2. **Alta:** pulsa `+ Nueva unidad`, captura `U-05` y la placa `JHM-3350-D`; opcionalmente captura `Rendimiento de referencia (L/100 km)` entre `0.01` y `100.00` con hasta dos decimales (vacío = `sin referencia`), y guarda.
3. **Clímax:** la franja confirma `Unidad U-05 creada.`, la fila aparece en su lugar del orden por código y el supervisor la encuentra en el armado sin reiniciar el sistema (`E09-REQ-24`). Si capturó referencia, primero se crea la unidad y después se envía a `PUT /api/v1/admin/combustible/unidades/:id/referencia`; la franja confirma `Referencia de U-05 actualizada: 12.35 L/100 km. Las comparaciones nuevas usarán esta referencia; los tramos ya cerrados conservan la suya.` y la celda muestra el valor con autor y hora. Si la referencia falla después de crear la unidad, la unidad permanece creada y el formulario sigue abierto para reintentar.
4. **Desactivación:** el administrador pulsa `Desactivar` en `U-01`. La fila queda atenuada con `Inactiva`, el armado deja de ofrecerla y un viaje abierto que la usa sigue cerrable (`E09-REQ-04`, `E09-REQ-25`).
5. **Reactivación:** `Reactivar` devuelve la fila al armado (`E09-REQ-08`).
- **Rutas de fallo:** un código repetido devuelve `409` y marca el campo sin cerrar el formulario. Referencia fuera de `0.01..100.00` o no numérica → `Captura un valor entre 0.01 y 100.00 L/100 km.`; más de dos decimales → `Usa hasta dos decimales.`; `400 VALIDATION_ERROR` con `fields.fuelReferenceL100km` repite el mensaje bajo el campo y en franja `danger`. Un fallo de red conserva los valores. Cambiar de pestaña con el formulario sucio pide un segundo clic.

### UJ-2 — Gasolinera y almacén con pin

1. **Entrada:** el administrador abre la pestaña `Gasolineras` y pulsa `+ Nueva gasolinera`.
2. **Captura:** escribe el nombre y hace clic en el mapa. La franja del mapa pasa de `Pendiente` a `Capturado` y los campos de latitud y longitud se llenan con seis decimales. Si Google Maps no carga, el respaldo SVG captura el pin igual.
3. **Clímax:** guarda y la gasolinera aparece en la tabla con su pin. El supervisor la elige como parada de combustible en el armado.
4. **Almacén:** repite en `Almacenes` con nombre, pin y `45` minutos. El armado suma 45 minutos de carga en esa parada (`E09-REQ-15`, `OKR-1`).
5. **Corrección posterior:** editar los minutos o el pin no altera las paradas de los viajes ya guardados (`E09-REQ-18`).
- **Rutas de fallo:** sin pin, el backend rechaza con `400` y la franja lo dice. Un pin lejano se encuadra en el respaldo gracias al cálculo sobre el pin de la fila. Guardar dos veces seguidas no crea duplicados porque el botón queda inutilizado mientras la petición está en vuelo.

### UJ-3 — El administrador corrige un parámetro del despacho

1. **Entrada:** pestaña `Parámetros del despacho`. Se ven los valores vigentes `15` y `20` y el `Último cambio`.
2. **Edición:** cambia el tiempo de servicio a `20` y el plazo de la reserva a `30`.
3. **Clímax:** guarda, la franja confirma y el pie muestra `r.ortega · hoy hh:mm`. El siguiente viaje guardado suma 20 minutos por parada y una reserva nueva vence a los 30 minutos (`E09-REQ-19`–`22`).
- **Rutas de fallo:** un valor fuera de `1..240` se marca bajo el campo y no se envía. Un fallo de red conserva ambos valores capturados.

## Microcopy

| Sí (usar) | No (evitar) |
|---|---|
| `Sin ayudantes en el catálogo.` | `No hay datos disponibles.` |
| `El supervisor no puede sumar ayudantes a un viaje hasta que exista al menos uno.` | `Oops, algo salió mal.` |
| `El código U-01 ya existe en otra unidad.` | `Error 409:` |
| `Falta el pin: marca el punto en el mapa.` | `Coordenadas inválidas.` |
| `Sin captura se guardan 30 minutos.` | `Default: 30.` |
| `Cambiar los minutos no toca las paradas de los viajes ya guardados.` | `Los cambios pueden afectar viajes.` |
| `3 activas · 1 inactiva` | `Total: 4` |
| `Rendimiento de referencia (L/100 km)` | `L/100 km` mezclado con `km/L`, o la unidad sin decir cuál es |
| `De 0.01 a 100.00 L/100 km · hasta dos decimales.` | `Cualquier valor positivo.` |
| `Vacío = sin referencia: la comparación de sus tramos quedará incompleta.` | `Opcional.` |
| `Captura un valor entre 0.01 y 100.00 L/100 km.` | `Valor inválido.` |
| `Usa hasta dos decimales.` | `Demasiados decimales.` |
| `Referencia de U-01 actualizada: 12.35 L/100 km. Las comparaciones nuevas usarán esta referencia; los tramos ya cerrados conservan la suya.` | `Guardado.` |
| `Referencia de U-01 retirada: la unidad queda sin referencia y sus comparaciones de tramo serán incompletas hasta fijar una nueva.` | `Referencia eliminada.` |
| `Sin captura` (solo para el último cambio de referencia no registrado y para minutos sin captura) | `—` o `N/A` como estado de la referencia; el estado es `sin referencia` |
| `Cambios sin guardar. Pulsa otra vez la pestaña para descartarlos.` | `¿Seguro que quieres salir?` |

- Los botones nombran el objeto: `Guardar unidad`, `Guardar gasolinera`, `Guardar almacén`, `Guardar parámetros`.
- Las acciones destructivas dicen `Desactivar` y nunca `Eliminar`.
- La franja nombra el registro afectado, no solo la operación: `Almacén Bodega Norte actualizado: 45 minutos de carga.`

## Interaction primitives and accessibility

- **Teclado:** `Tab` recorre pestañas, botones de la barra, filas y formulario en ese orden. Las flechas mueven el foco entre pestañas. `Enter` abre la fila seleccionada. `Escape` cierra el formulario abierto y devuelve el foco al botón que lo abrió.
- **Foco:** el `focus-ring` de `2px` se aplica a pestañas, filas, botones y campos. Al abrir un formulario, el foco entra al primer campo; al cerrarlo, vuelve al disparador.
- **Anuncios:** la franja `ok` usa `role="status"`, la franja `danger` usa `role="alert"`, el error de campo se enlaza con `aria-describedby` y el campo marcado lleva `aria-invalid="true"`.
- **Etiquetas:** cada campo tiene `label` visible; los obligatorios marcan `*` y `aria-required`. El mapa de respaldo lleva `aria-label="Mapa de respaldo del catálogo"` y sus coordenadas son el camino accesible para quien no puede usar el mapa.
- **Objetivos:** en web la altura mínima es `36px` en botones y campos; en pantallas estrechas los botones de fila pasan a `44px`. Contraste heredado de `DESIGN.md` sin excepciones.
- **Sin mapas simultáneos:** solo existe un mapa en pantalla, el del formulario abierto.

## Requirements map

| Requisito | Sección |
|---|---|
| `E09-REQ-01`–`04` | [Screens and surfaces](#screens-and-surfaces), [Component patterns](#component-patterns), [State patterns](#state-patterns) |
| `E09-REQ-05`–`08` | [Component patterns](#component-patterns), [Key flows](#key-flows) `UJ-1` |
| `E09-REQ-09`–`12` | [Screens and surfaces](#screens-and-surfaces), [State patterns](#state-patterns) |
| `E09-REQ-13`, `14` | [Component patterns](#component-patterns) bloque de pin, [State patterns](#state-patterns) pin faltante, `UJ-2` |
| `E09-REQ-15`–`18` | [Component patterns](#component-patterns) medidor de minutos, `UJ-2` |
| `E09-REQ-19`–`22` | [Screens and surfaces](#screens-and-surfaces), [State patterns](#state-patterns), `UJ-3` |
| `E09-REQ-23`–`25` | No-UI, comunicados en [State patterns](#state-patterns) y [Microcopy](#microcopy) |
| Referencia de rendimiento de la unidad (administrada en la pestaña `Unidades` de `E09`; semántica y endpoints de `E04`, alineada 2026-12-15) | [Component patterns](#component-patterns) `fuel-reference-field` y [State patterns](#state-patterns). Regida por `E04-REQ-58`..`62` y `E04-REQ-66`..`68`, `AD-52`/`AD-53`; `E09` sigue administrando el catálogo y `E04` es dueño de la semántica y los endpoints |

## Story anchors

| Historia | Secciones que la fijan | Requisitos |
|---|---|---|
| `9.1` Unidades, operadores y ayudantes | [Screens and surfaces](#screens-and-surfaces), [Component patterns](#component-patterns), [State patterns](#state-patterns), [Microcopy](#microcopy), `UJ-1`; incluye el campo de referencia de la unidad en `L/100 km` (semántica/endpoints de `E04`, historia 4.4) | `REQ-01`–`12`, `23`–`25` |
| `9.2` Gasolineras y almacenes con pin | [Component patterns](#component-patterns) bloque de pin y respaldo SVG, [State patterns](#state-patterns), `UJ-2` | `REQ-13`–`18` |
| `9.3` Parámetros del despacho | [Screens and surfaces](#screens-and-surfaces), [Component patterns](#component-patterns) formulario de parámetros, `UJ-3` | `REQ-19`–`22` |
