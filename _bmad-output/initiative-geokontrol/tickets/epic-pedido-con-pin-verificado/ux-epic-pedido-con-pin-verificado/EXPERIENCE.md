---
name: "E01: Pedido con pin verificado"
status: final
updated: "2026-12-07"
sources:
  - "../../../ux-system-geokontrol/DESIGN.md"
  - "../../../ux-system-geokontrol/EXPERIENCE.md"
  - "../epic-pedido-con-pin-verificado.md"
  - "../prd-epic-pedido-con-pin-verificado/prd-epic-pedido-con-pin-verificado.md"
  - "../../../arch-spine-geokontrol/arch-spine-geokontrol.md"
---

# E01: Pedido con pin verificado — Contrato de Experiencia (`EXPERIENCE.md`)

> Contrato UX de `E01`. Hereda en solo lectura [DESIGN.md](../../../ux-system-geokontrol/DESIGN.md) y [EXPERIENCE.md](../../../ux-system-geokontrol/EXPERIENCE.md). En caso de conflicto entre prototipos y contratos escritos, prevalecen `DESIGN.md` y este documento.

## Foundation

- **Herencia visual:** `E01` aplica la paleta Cartografía Táctica (Día y Noche), tipografía `tabular-nums`, bordes `1px` y componentes de [DESIGN.md](../../../ux-system-geokontrol/DESIGN.md#colors) sin crear tokens nuevos.
- **Plataforma:** `E01` corre únicamente en `apps/web` para `Vendedor` y `Administrador`; las superficies de `Supervisor`, `Dueño` y `Operador` corresponden a `E02`..`E08`.
- **Alcance no visual (`E01-S1`, `E01-S2`):** El sembrado CLI del primer `administrador` (`E01-REQ-19`), el almacenamiento de bitácora OSRM (`E01-REQ-22`) y la expiración técnica de cookie (`E01-REQ-16`) operan fuera de UI según la [Espina de arquitectura](../../../arch-spine-geokontrol/arch-spine-geokontrol.md).

## Information Architecture

La aplicación muestra al usuario únicamente las rutas autorizadas para su rol (`E01-REQ-17`, `AD-14`).

| Superficie | Ruta de entrada | Rol | Proporción y navegación | Requisitos cubiertos |
|---|---|---|---|---|
| **Iniciar sesión** | `/login` | Público | Tarjeta centrada sobre `{colors.surface}` sin barra de navegación | `E01-REQ-16` |
| **Cambio obligatorio de contraseña** | `/cambiar-clave` | Cuenta con `must_change_password` | Puerta bloqueante centrada sin menú hasta reemplazar la clave temporal | `E01-REQ-21` |
| **Mostrador: Capturar pedido** | `/mostrador` (pestaña 1) | `vendedor` | Barra superior compacta; `40%` formulario izquierdo y `60%` mapa derecho | `E01-REQ-01`..`10`, `E01-REQ-22` |
| **Mostrador: Pedidos del día** | `/mostrador` (pestaña 2) | `vendedor` | Barra superior compacta; `40%` tabla con `detail-drawer` y `60%` mapa derecho | `E01-REQ-11`..`15`, `E01-REQ-22` |
| **Consola admin: Cuentas y roles** | `/admin/cuentas` | `administrador` | Barra superior y barra lateral colapsable de `{spacing.sidebar-width}` (`205px`) | `E01-REQ-17`, `E01-REQ-19`..`21` |
| **Consola admin: Empresa y centro** | `/admin/empresa` | `administrador` | Barra lateral colapsable; `42%` datos de empresa (`AD-1`) y `58%` mapa del centro | `E01-REQ-18` |

- **Ajuste de sistema respecto al padre:** `Administrador` adopta la barra lateral colapsable (`205px`) igual que `Supervisor` y `Dueño` para separar cuentas y empresa.
- **Redirección por rol:** Al completar autenticación o cambio de clave, el sistema redirige al inicio del rol (`E01-REQ-17`).

→ Prototipos de referencia: [login-cambio-password.html](mockups/login-cambio-password.html), [vendedor-mostrador.html](mockups/vendedor-mostrador.html), [admin-consola.html](mockups/admin-consola.html).

## Component Patterns

- **Pestañas del mostrador:** El panel izquierdo (`40%`) muestra dos pestañas fijas: `Capturar pedido` y `Pedidos del día` con conteo en `{colors.muted}`.
- **Autocompletado y pines previos:** Al seleccionar un cliente previo, el formulario despliega botones de `Punto de entrega` verificado debajo del campo cliente (`E01-REQ-02`).
- **Ficha de validación vial (`pin-result-card`):** El componente muestra tres variantes excluyentes en `{rounded.lg}` según la respuesta de OSRM desde backend (`E01-REQ-05`, `E01-REQ-06`, `AD-12`):
  - `Ruta disponible`: fondo `{colors.ok-bg}`, texto `{colors.ok-foreground}`, primer ETA con `tabular-nums`, distancia y botón `Guardar pedido` habilitado (`E01-REQ-07`).
  - `Fuera de cobertura`: fondo `{colors.warn-bg}`, texto `{colors.warn-foreground}`, pin editable en mapa y botón `Guardar pedido` deshabilitado.
  - `Ruteo no disponible`: fondo `{colors.danger-bg}`, texto `{colors.danger-foreground}`, aviso de incidente registrado y botón `Guardar pedido` deshabilitado.
- **Aviso de entrega conjunta (`alert-banner-warn`):** Cuando el cliente tiene un pedido activo hoy, el panel muestra la alerta en `{colors.warn-bg}` con acción `Vincular entrega conjunta` (`E01-REQ-08`, `E01-REQ-09`).
- **Campos bloqueados en `detail-drawer`:** En pedidos guardados, domicilio y coordenadas usan fondo `{colors.muted}` y atributo de solo lectura (`E01-REQ-12`).
- **Modales únicos:** La consola usa un modal a la vez para `Nueva cuenta`, `Emitir contraseña temporal` y `Confirmar cancelación` (`E01-REQ-14`, `E01-REQ-19`, `E01-REQ-21`).

## State Patterns

### Matriz de estados de E01

| Estado | Superficie | Comportamiento del sistema |
|---|---|---|
| **Carga inicial** | `/mostrador` y `/admin/*` | El sistema muestra esqueletos en tablas y mapas mientras carga datos iniciales sin bloquear la barra superior ni lateral. |
| **Sin conexión o falla de red** | Cualquier vista web | El sistema conserva los campos capturados, muestra alerta `{colors.danger-bg}` debajo del formulario y habilita reintento sin recargar. |
| **Credenciales inválidas o cuenta inactiva** | `/login` | El formulario conserva el `username`, limpia la contraseña y muestra alerta `{colors.danger-bg}` sin revelar qué campo falló (`E01-REQ-16`). |
| **Sesión expirada o revocada** | `/login` | El sistema redirige a `/login` y muestra aviso `{colors.warn-bg}` indicando cierre por inactividad o cambio administrativo (`E01-REQ-21`). |
| **Cambio obligatorio de contraseña** | `/cambiar-clave` | El sistema oculta la navegación del producto y bloquea toda ruta hasta guardar la nueva contraseña (`E01-REQ-21`). |
| **Error de validación de nueva clave** | `/cambiar-clave` | El sistema marca el campo en `{colors.danger-foreground}` y lista el requisito incumplido debajo sin borrar el progreso válido. |
| **Centro de distribución sin configurar** | `/mostrador` | El mostrador muestra alerta `{colors.danger-bg}`, deshabilita `Validar pin` y `Guardar pedido` y pide configuración al administrador (`E01-REQ-18`). |
| **Validando pin en OSRM** | `/mostrador` | El sistema deshabilita `Validar pin` y `Guardar pedido`, muestra estado neutro en `pin-result-card` y espera respuesta del backend (`E01-REQ-05`). |
| **Entrega conjunta con domicilio distinto** | `/mostrador` | El sistema deshabilita el vínculo conjunto y muestra nota aclaratoria manteniendo ambos pedidos independientes (`E01-REQ-10`). |
| **Error de guardado en formulario** | `/mostrador` y `/admin/*` | El sistema conserva todos los datos capturados y muestra el mensaje de error debajo del formulario sin recargar. |
| **Lista de pedidos del día vacía** | `/mostrador` | El panel muestra conteo `0` y botón primario `Capturar primer pedido` que cambia a la pestaña de captura. |
| **Pedido en estado `capturado`** | `/mostrador` | `detail-drawer` permite editar los 7 campos permitidos (incluyendo referencias), bloquea domicilio y pin, muestra autor y hora y habilita `Cancelar pedido directo` (`E01-REQ-11`, `E01-REQ-12`, `E01-REQ-14`). |
| **Pedido en estado `asignado`** | `/mostrador` | `detail-drawer` bloquea todo campo de edición, muestra estado `Solo lectura` y habilita `Solicitar cancelación al supervisor` (`E01-REQ-13`, `E01-REQ-15`). |
| **Último administrador activo** | `/admin/cuentas` | El backend rechaza desactivar o cambiar el rol del último `administrador` y la vista muestra alerta `{colors.danger-bg}` (`E01-REQ-20`). |
| **Acceso por URL no autorizada** | Cualquier ruta web | El sistema bloquea la vista no permitida y redirige al usuario a su ruta inicial según su rol (`E01-REQ-17`). |

### Storyboards de transición en pantalla (`Keyframes`)

- **Validación vial en mostrador (`K0 -> K1 -> K2`):**
  1. `K0` (Pin colocado o movido): `Guardar pedido` permanece deshabilitado mientras `pin-result-card` pide validar ruta.
  2. `K1` (Validando): `Validar pin` y `Guardar pedido` pasan a deshabilitado; `pin-result-card` muestra consulta en curso hacia OSRM (`E01-REQ-05`).
  3. `K2a` (`Ruta disponible`): `pin-result-card` cambia a `{colors.ok-bg}`, muestra primer ETA en `tabular-nums`, traza la ruta de referencia efímera en el mapa con `fitBounds` y habilita `Guardar pedido` (`E01-REQ-07`).
  4. `K2b` (`Fuera de cobertura` o `Ruteo no disponible`): `pin-result-card` cambia a `{colors.warn-bg}` o `{colors.danger-bg}` y mantiene bloqueado `Guardar pedido` (`E01-REQ-06`).
- **Puerta de contraseña temporal (`K0 -> K1 -> K2`):**
  1. `K0` (Login con clave temporal): El usuario envía credenciales válidas en `/login`.
  2. `K1` (Cambio obligatorio): El sistema redirige a `/cambiar-clave` sin barra lateral ni enlaces hacia el sistema (`E01-REQ-21`).
  3. `K2` (Acceso concedido): El sistema guarda la nueva clave y abre directamente `/mostrador` o `/admin/cuentas` según rol (`E01-REQ-17`).

## Interaction Primitives

- **Colocar y mover pin:** El vendedor o administrador puede buscar una dirección aproximada en Google Places (que coloca el pin, acerca el zoom y prellena `Domicilio de entrega` para edición manual) o hacer clic/arrastrar el marcador en el mapa para afinarlo sin modificar el texto de `Domicilio de entrega`; mover un pin previo exige nueva validación OSRM (`E01-REQ-03`, `E01-REQ-05`).
- **Selección en tabla con teclado:** El usuario navega filas con `Tab` y abre `detail-drawer` con `Enter` mostrando `{colors.focus-ring}` de `2px`.
- **Alternancia de barra lateral admin:** El botón `☰` de la barra superior alterna el menú lateral del administrador entre `205px` y `0px`.
- **Confirmación antes de cancelar:** Al pulsar `Cancelar pedido directo` o `Solicitar cancelación al supervisor`, el sistema abre un modal de confirmación antes de mutar el estado (`E01-REQ-14`, `E01-REQ-15`).

## Key Flows

### E01-UJ-1 — Vendedor captura pedido y reutiliza o ajusta pin verificado

1. El vendedor inicia sesión en `/login` y abre `/mostrador` en la pestaña `Capturar pedido` (`E01-REQ-16`, `E01-REQ-17`).
2. Captura folio ERP y fecha probable, y escribe el nombre del cliente para activar sugerencias previas (`E01-REQ-01`, `E01-REQ-02`).
3. Selecciona un `Punto de entrega` guardado o busca la dirección en Google Places (que coloca el pin inicial, acerca el mapa y rellena `Domicilio de entrega`), ajusta el texto si difiere de lo dictado por el cliente y completa referencias opcionales en una línea, teléfono, horarios y observaciones (`E01-REQ-01`, `E01-REQ-03`).
4. Regresa al mapa y afina la colocación del pin junto con el cliente mediante clic o arrastre, sin alterar la información ya capturada en `Domicilio de entrega` (`E01-REQ-03`).
5. Pulsa `Validar pin`; el backend consulta OSRM desde el centro de distribución, devuelve `Ruta disponible` con primer ETA y traza el recorrido efímero con `fitBounds` para confirmar junto con el cliente que la ruta apunta a la población correcta (`E01-REQ-05`, `E01-REQ-07`). Si detectan confusión, afina el pin (el trazo se limpia hasta revalidar).
6. **Clímax:** Pulsa `Guardar pedido`; el sistema congela coordenadas y primer ETA en `capturado` (`E01-REQ-07`, `E01-REQ-22`, `INV-12`).
7. **Actualización de pin:** Si el vendedor movió un pin guardado, el sistema actualiza futuras ventas sin alterar históricos (`E01-REQ-04`).
- **Rutas de fallo:** Si OSRM responde `Fuera de cobertura` o `Ruteo no disponible`, el sistema bloquea el guardado y distingue cobertura de falla operativa (`E01-REQ-06`, `AD-12`).

### E01-UJ-2 — Segunda compra del mismo cliente el mismo día

1. El vendedor selecciona en `/mostrador` un cliente que ya tiene un pedido activo capturado hoy (`E01-REQ-02`).
2. El sistema muestra `alert-banner-warn` con folio y domicilio del pedido previo del día (`E01-REQ-08`).
3. **Clímax (mismo domicilio):** El vendedor elige el mismo punto verificado y confirma `Vincular entrega conjunta` (`E01-REQ-09`).
4. **Rama (domicilio distinto):** El vendedor captura o selecciona otro domicilio; el sistema bloquea la asociación conjunta y separa ambos pedidos (`E01-REQ-10`).

### E01-UJ-3 & E01-UJ-4 — Corrección en `capturado` y cancelación directa o solicitada

1. El vendedor abre la pestaña `Pedidos del día`, filtra por folio o cliente y selecciona una fila (`E01-REQ-11`).
2. **Si está `capturado`:** Edita folio, fecha, cliente, referencias, teléfono, horarios u observaciones en `detail-drawer` mientras domicilio y pin permanecen bloqueados (`E01-REQ-11`, `E01-REQ-12`).
3. **Si está `capturado` y cancela:** Confirma `Cancelar pedido directo`; el pedido pasa a `cancelado` y publica aviso en tablero (`E01-REQ-14`).
4. **Si está `asignado` (`E02`):** `detail-drawer` bloquea toda edición; al confirmar `Solicitar cancelación al supervisor`, pasa a `cancelación solicitada` y notifica al supervisor (`E01-REQ-13`, `E01-REQ-15`).

### E01-UJ-5 — Administrador configura cuentas, empresa y centro de distribución

1. El administrador sembrado por CLI inicia sesión en `/login` y accede a `/admin/cuentas` (`E01-REQ-16`, `E01-REQ-17`).
2. Abre `/admin/empresa` desde la barra lateral, actualiza datos de la empresa (`AD-1`) y fija el pin del centro de distribución en el mapa (`E01-REQ-18`).
3. Regresa a `/admin/cuentas`, crea cuentas con `username` único y rol fijo mediante `+ Nueva cuenta` (`E01-REQ-19`).
4. **Clímax:** Al desactivar una cuenta, cambiar rol o emitir contraseña temporal, el sistema revoca sesiones activas y fuerza cambio al ingresar (`E01-REQ-21`).
- **Ruta de fallo:** Si intenta desactivar o cambiar el rol del último `administrador` activo, el sistema rechaza el cambio y muestra alerta (`E01-REQ-20`).

## Microcopy and Accessibility

### Ejemplos de tono operativo en E01

| Sí (usar) | No (evitar) |
|---|---|
| `"Ruta disponible · 38 min (24.6 km)"` | `"¡Listo! Ruta calculada con éxito 🎉"` |
| `"Fuera de cobertura: mueve el pin a una vía transitable"` | `"Error 422 en coordenadas"` |
| `"Ruteo no disponible: el servicio interno no respondió"` | `"Sin cobertura temporal, intenta más tarde"` |
| `"Domicilio y pin quedan bloqueados después de guardar. Si la ubicación está mal, cancela y recaptura."` | `"No puedes editar este campo"` |
| `"No puedes desactivar al último administrador activo de la instalación."` | `"Operación prohibida (último admin)"` |
| `"Tu cuenta ingresó con una contraseña temporal. Define una nueva para entrar."` | `"Debes actualizar tus credenciales"` |

### Accesibilidad y teclado

- Todo elemento interactivo (filas de tabla, pestañas, chips de pin previo, botón `☰` y botones de modal) mantiene `focus-ring` visible de `2px` en `{colors.focus-ring}`.
- Los campos de contraseña incluyen botón `Mostrar / Ocultar` accesible por teclado y atributos `autocomplete` estándar (`username`, `current-password`, `new-password`).
- Las tablas y tarjetas muestran cifras de tiempo, distancia y teléfonos con `tabular-nums` y los folios ERP y `username` en `{typography.mono}`.

## Visual References

> En caso de conflicto entre los prototipos HTML y este contrato, prevalecen [DESIGN.md](../../../ux-system-geokontrol/DESIGN.md) y este `EXPERIENCE.md`.

- **Login y cambio obligatorio de contraseña:** [login-cambio-password.html](mockups/login-cambio-password.html) — ilustra `/login`, errores de credenciales o sesión revocada, `/cambiar-clave` con reglas en línea y Modo Día/Noche (`E01-REQ-16`, `E01-REQ-21`).
- **Mostrador del vendedor (`40% / 60%`):** [vendedor-mostrador.html](mockups/vendedor-mostrador.html) — ilustra pestañas fijas `Capturar pedido | Pedidos del día`, pines previos, entrega conjunta, los 3 estados OSRM, bloqueo de centro sin configurar, `detail-drawer` editable/bloqueado y modal de cancelación (`E01-REQ-01`..`15`, `E01-REQ-22`).
- **Consola del administrador:** [admin-consola.html](mockups/admin-consola.html) — ilustra barra lateral colapsable de `205px`, tabla de cuentas y roles, modales de alta y contraseña temporal, resguardo del último administrador y mapa del centro de distribución (`E01-REQ-17`..`21`).
