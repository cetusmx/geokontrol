---
title: "E01: Pedido con pin verificado — Epic PRD"
template: prd-epic
label: "Epic PRD"
version: 1.2.0
status: final
created: "2026-12-06"
updated: "2026-12-07"
sources:
  - "_bmad-output/initiative-geokontrol/tickets/epic-pedido-con-pin-verificado/epic-pedido-con-pin-verificado.md"
  - "_bmad-output/initiative-geokontrol/prd-geokontrol/prd-geokontrol.md"
  - "_bmad-output/initiative-geokontrol/arch-spine-geokontrol/arch-spine-geokontrol.md"
  - "_bmad-output/initiative-geokontrol/ux-system-geokontrol/ux-system-geokontrol.md"
  - "_bmad-output/initiative-geokontrol/ux-system-geokontrol/EXPERIENCE.md"
---

# E01: Pedido con pin verificado — Epic PRD

## Table of Contents

- [Context](#context) — objetivo, capacidad `CAP-1`, habilitación de `KR-1.1`, invariantes y fuera de alcance
- [Journeys and flows](#journeys-and-flows) — flujos de vendedor (`E01-UJ-1`..`4`) y administrador (`E01-UJ-5`)
- [Requirements](#requirements) — 22 requisitos atómicos en sintaxis EARS (`E01-REQ-01`..`22`)
- [Rules, edge cases and failure modes](#rules-edge-cases-and-failure-modes) — tabla de reglas, casos límite y diagrama de estados del pedido
- [Instrumentation](#instrumentation) — evidencia de primer ETA, bitácora OSRM y trazabilidad de autor
- [Seams](#seams) — costuras con ERP, Google Maps, OSRM y `E02`
- [Changes to the parent](#changes-to-the-parent) — ajustes aplicados al PRD de la iniciativa
- [Chunky story slice map](#chunky-story-slice-map) — 4 historias verticales y matriz de cobertura 100%
- [Open questions](#open-questions) — detalles diferidos a `E02` y `E05`

## Context

- **Documento padre:** [PRD de la iniciativa](../../prd-geokontrol/prd-geokontrol.md) · [Ticket de la épica](epic-pedido-con-pin-verificado.md) · [Espina de arquitectura](../../arch-spine-geokontrol/arch-spine-geokontrol.md).
- **Objetivo de la épica:** Permitir que el vendedor en mostrador capture cada pedido con domicilio y pin verificados una sola vez frente al cliente, obteniendo su primer tiempo estimado desde el centro de distribución configurado por el administrador, sobre la semilla base del sistema y el control de cuentas por rol.
- **Capacidades cubiertas:** Captura del pedido con punto verificado ([CAP-1](../../prd-geokontrol/prd-geokontrol.md#capabilities-matrix)).
- **OKR que habilita:** Tiempo para responder qué pasó en un viaje ([OKR-1 / KR-1.1](../../prd-geokontrol/prd-geokontrol.md#okrs) → banda objetivo `Good` ≤ 2 min en la consulta del dueño sobre el viaje pasado). E01 habilita esa meta guardando el punto de entrega verificado y el primer tiempo estimado al momento de la venta; no mide rapidez del vendedor ni del supervisor.
- **Invariantes vinculantes:**
  - Ruteo solo por el backend ([INV-11](../../prd-geokontrol/prd-geokontrol.md#invariants)).
  - Pin capturado una vez ([INV-12](../../prd-geokontrol/prd-geokontrol.md#invariants)).
  - ETA y alertas en el backend ([INV-13](../../prd-geokontrol/prd-geokontrol.md#invariants)).
  - Aislamiento por empresa ([INV-15](../../prd-geokontrol/prd-geokontrol.md#invariants)), cumplido por despliegue aislado por empresa ([AD-1](../../arch-spine-geokontrol/arch-spine-geokontrol.md#ad-1--una-instalación-por-empresa)).
- **Fuera de alcance de esta épica:**
  - Cobros, pagos, facturación o integración en línea con el ERP (solo se captura el folio externo).
  - Medición de desempeño o tiempos de atención de vendedores en mostrador o supervisores.
  - Agrupación de pedidos en paradas, asignación de unidades u operadores y alertas por envíos abiertos tras cierto tiempo (`E02` y `E05`).
  - Vistas operativas de despacho, combustible, dispositivos o auditoría (`E02`..`E08`), más allá del modelo de sesión y roles (`AD-14`).
  - Notificaciones por canales externos fuera del tablero web (`D-8`).

## Journeys and flows

### E01-UJ-1 — Vendedor captura pedido nuevo o reutilizando domicilio verificado

- **Protagonista:** `vendedor` en mostrador (`apps/web`, vista `40/60`) con el cliente delante.
- **Inicio:** El cliente concluye la compra en el ERP y el vendedor recibe el folio de remisión, ticket o factura.
- **Recorrido:**
  1. El vendedor inicia sesión con su cuenta y abre la vista de captura y pedidos del día (`E01-REQ-16`, `E01-REQ-17`).
  2. Captura **Folio de remisión / factura**, **Fecha probable de entrega**, **Nombre del cliente**, **Domicilio de entrega**, **Referencias** (opcional, para ubicar el domicilio), **Teléfono**, **Horarios de entrega** y **Observaciones** (`E01-REQ-01`).
  3. Al escribir el nombre del cliente, el sistema ofrece autocompletado con clientes existentes; al elegir uno, muestra sus domicilios verificados previos con su pin asociado (`E01-REQ-02`, `E01-REQ-03`).
  4. El vendedor selecciona un domicilio previo (el pin se ubica automáticamente) o captura uno nuevo; si ajusta el pin en el mapa antes de guardar, el sistema actualiza ese punto de entrega guardado para futuras ventas sin modificar pedidos previos (`E01-REQ-03`, `E01-REQ-04`).
  5. El cliente valida en pantalla que el domicilio y la posición del pin son correctos.
  6. El backend consulta OSRM usando el pin del centro de distribución como origen (`E01-REQ-05`, `E01-REQ-06`): si responde `ruta disponible`, devuelve el primer tiempo estimado y habilita el guardado (`E01-REQ-07`).
- **Momento de valor y cierre:** El vendedor guarda el pedido en estado `capturado` con sus coordenadas congeladas para ese pedido y su primer tiempo estimado persistido (`E01-REQ-07`, `E01-REQ-22`).

### E01-UJ-2 — Segunda compra del mismo cliente en el mismo día (entrega conjunta sugerida)

- **Protagonista:** Un segundo `vendedor` en mostrador con el mismo cliente el mismo día.
- **Inicio:** El cliente hace otra compra ese mismo día; el sistema aún no sabe si va al mismo domicilio o a otro distinto.
- **Recorrido:**
  1. El segundo vendedor selecciona al cliente mediante el autocompletado de nombre (`E01-REQ-02`).
  2. El sistema detecta que existe al menos un pedido activo de ese cliente creado ese mismo día y muestra un aviso para sugerir entrega conjunta (`E01-REQ-08`).
  3. Si el pedido va al **mismo domicilio/punto de entrega**, el vendedor lo vincula como entrega conjunta sugerida al pedido previo (`E01-REQ-09`).
  4. Si el pedido va a un **domicilio distinto**, el sistema impide agruparlos y gestiona ambos envíos por separado (`E01-REQ-10`).
- **Momento de valor y cierre:** Si comparten domicilio, el supervisor en `E02` ve ambos pedidos asociados para despacharlos juntos si la carga lo permite; si van a domicilios distintos, quedan independientes.

### E01-UJ-3 — Corrección de datos de captura (sin tocar domicilio ni pin)

- **Protagonista:** `vendedor` que detecta un error en folio, fecha probable de entrega, nombre, referencias, teléfono, horarios u observaciones después de guardar.
- **Recorrido:**
  1. Mientras el pedido siga en estado `capturado`, el vendedor abre el registro y corrige cualquiera de esos campos permitidos (`E01-REQ-11`).
  2. El domicilio de entrega y la posición del pin permanecen bloqueados; si el error está en la ubicación, debe cancelar el pedido y capturar uno nuevo (`E01-REQ-12`, `E01-REQ-14`).
  3. Una vez que el supervisor asigna el pedido a una unidad en `E02`, el sistema bloquea toda edición desde mostrador (`E01-REQ-13`).
- **Cierre:** El pedido conserva su punto de entrega y registra la modificación con autor y hora.

### E01-UJ-4 — Cancelación inmediata en mostrador vs. cancelación de pedido ya asignado

- **Protagonista:** `vendedor` en mostrador (y `supervisor` en tablero cuando ya existe asignación).
- **Flujo A (pedido `capturado`, sin asignar):**
  1. El cliente cancela la compra durante la visita en tienda, o el vendedor corrige un error de domicilio/pin cancelando el registro.
  2. El vendedor ejecuta la cancelación directa; el pedido pasa a estado `cancelado` sin intervención del supervisor y publica un aviso informativo en tablero (`E01-REQ-14`).
- **Flujo B (pedido `asignado` en `E02`):**
  1. El cliente regresa días después a cancelar una compra ya asignada a una unidad de reparto.
  2. El vendedor solicita la cancelación en mostrador; el pedido pasa a estado `cancelación solicitada` (sin mostrarse como `cancelado` aún) y dispara una notificación inmediata al supervisor en su tablero (`E01-REQ-15`).
  3. El supervisor atiende la alerta en su consola, concluye la cancelación hacia estado `cancelado` y reorganiza el reparto (`E02`).

### E01-UJ-5 — Administrador gestiona cuentas, roles y centro de distribución

- **Protagonista:** `administrador` (con la primera cuenta sembrada por CLI en `infra/`).
- **Inicio:** El administrador inicia sesión en la vista administrativa de ancho completo (sin acceso operativo ni de auditoría).
- **Recorrido:**
  1. Configura los datos básicos de la empresa (`AD-1`) y fija en el mapa el **punto del centro de distribución** desde donde OSRM calculará los primeros tiempos estimados (`E01-REQ-18`).
  2. Da de alta cuentas individuales con `username` único, contraseña inicial y rol fijo (`vendedor`, `supervisor`, `dueño` o `administrador`) (`E01-REQ-19`).
  3. Cuando desactiva una cuenta, cambia su rol o emite un restablecimiento temporal de contraseña (que obliga a cambiarla al siguiente ingreso), el sistema revoca sus sesiones activas al instante e impide desactivar al último `administrador` activo (`E01-REQ-20`, `E01-REQ-21`).
- **Momento de valor y cierre:** Cada persona opera únicamente en su vista de rol y el cálculo de rutas parte del centro de distribución oficial de la instalación.

```mermaid
flowchart TD
  A["Vendedor selecciona cliente y domicilio/pin"] --> B{"¿Cliente tiene pedido activo hoy?"}
  B -->|"Sí"| C["Muestra aviso de envío previo del día"]
  B -->|"No"| D["Continúa captura normal"]
  C --> C1{"¿Mismo domicilio?"}
  C1 -->|"Sí"| C2["Asocia como entrega conjunta sugerida"]
  C1 -->|"No"| D
  C2 --> E{"Validación OSRM desde centro de distribución (AD-12)"}
  D --> E
  E -->|"Ruta disponible"| F["Guarda pedido en estado capturado + primer ETA"]
  E -->|"Fuera de cobertura"| G["Bloquea guardado; pin editable"]
  E -->|"Ruteo no disponible"| H["Registra incidente; bloquea guardado"]
  F --> I{"¿Cambio posterior?"}
  I -->|"Sin asignar: error datos"| J["Edita campos excepto domicilio y pin"]
  I -->|"Sin asignar: error domicilio/pin o cancelación"| K["Vendedor cancela directo -> estado cancelado"]
  I -->|"Ya asignado (E02): edición"| L["Bloqueada toda edición"]
  I -->|"Ya asignado (E02): cancelación"| M["Estado cancelación solicitada + alerta inmediata a supervisor"]
```

## Requirements

### Captura, pin y entrega conjunta

- **E01-REQ-01 — Captura de campos del pedido:** WHEN el vendedor captura un pedido, el formulario shall requerir folio, fecha probable, cliente, domicilio, teléfono y horarios, con referencias y observaciones opcionales.
- **E01-REQ-02 — Autocompletado de clientes previos:** WHEN el vendedor escribe el nombre del cliente, el sistema shall sugerir clientes previos y mostrar sus puntos de entrega verificados al elegir uno.
- **E01-REQ-03 — Reutilización y ajuste de pin previo:** WHEN el vendedor elige un punto de entrega guardado, el mapa shall ubicar el pin en sus coordenadas y permitir moverlo antes de guardar.
- **E01-REQ-04 — Actualización del punto sin alterar históricos:** WHEN el vendedor guarda un pedido tras mover un pin guardado, el sistema shall actualizar ese punto de entrega sin modificar pedidos previos.
- **E01-REQ-05 — Validación vial en backend:** WHEN el vendedor valida un pin, el backend shall consultar OSRM desde el centro de distribución sin exponer OSRM al navegador (`INV-11`).
- **E01-REQ-06 — Rechazo por cobertura o indisponibilidad:** IF OSRM responde fuera de cobertura o falla, THEN el sistema shall bloquear el guardado, mostrar el estado y registrar incidente solo por falla (`AD-12`).
- **E01-REQ-07 (OKR-1) — Persistencia única y primer ETA:** WHEN OSRM confirma ruta disponible, el sistema shall guardar el pedido en `capturado` con coordenadas congeladas y primer tiempo estimado para `KR-1.1` (`INV-12`, `INV-13`).
- **E01-REQ-08 — Aviso de pedido previo del mismo día:** WHEN el vendedor elige un cliente con un pedido activo creado hoy, el sistema shall mostrar un aviso sugiriendo entrega conjunta.
- **E01-REQ-09 — Asociación por mismo domicilio:** WHEN el vendedor confirma entrega conjunta sobre el mismo punto de entrega del día, el sistema shall vincular ambos pedidos para el supervisor.
- **E01-REQ-10 — Separación por domicilio distinto:** IF el pedido del mismo día apunta a otro domicilio, THEN el sistema shall impedir la asociación como entrega conjunta.

### Edición y cancelación de pedidos

- **E01-REQ-11 — Edición permitida en estado capturado:** WHILE el pedido está en `capturado`, el sistema shall permitir al vendedor editar folio, fecha, cliente, referencias, teléfono, horarios y observaciones con autor y hora.
- **E01-REQ-12 — Bloqueo de ubicación tras guardar:** El sistema shall bloquear la edición de domicilio y pin en todo pedido ya guardado.
- **E01-REQ-13 — Bloqueo total de pedido asignado:** WHILE el pedido está asignado a una unidad, el sistema shall bloquear toda edición del vendedor sobre el pedido.
- **E01-REQ-14 — Cancelación directa sin asignar:** WHILE el pedido está en `capturado`, WHEN el vendedor lo cancela, el sistema shall pasarlo a `cancelado` y publicar aviso en tablero.
- **E01-REQ-15 — Solicitud de cancelación en pedido asignado:** WHILE el pedido está asignado, WHEN el vendedor solicita cancelarlo, el sistema shall pasarlo a `cancelación solicitada` y notificar de inmediato al supervisor.

### Base operativa, sesiones y administración

- **E01-REQ-16 — Autenticación con sesión opaca:** El backend shall autenticar cuentas web por `username` y contraseña con cookie `HttpOnly`, expiración de 12 horas por inactividad y tope de 7 días (`AD-14`).
- **E01-REQ-17 — Aislamiento de permisos por rol:** El backend shall restringir cada operación de E01 a su rol autorizado (`vendedor` en mostrador y `administrador` en cuentas y empresa) (`AD-14`).
- **E01-REQ-18 — Configuración de empresa y centro de distribución:** El sistema shall permitir al administrador actualizar datos de la empresa (`AD-1`) y fijar el punto del centro de distribución para OSRM.
- **E01-REQ-19 — Gestión de cuentas y roles:** El sistema shall permitir al administrador crear cuentas con `username` único y rol fijo (`vendedor`, `supervisor`, `dueño`, `administrador`), sembrando el primero por CLI (`AD-14`).
- **E01-REQ-20 — Resguardo del último administrador activo:** IF el administrador intenta desactivar o cambiar de rol al último administrador activo, THEN el sistema shall rechazar la operación.
- **E01-REQ-21 — Revocación inmediata y contraseña temporal:** WHEN el administrador desactiva una cuenta, cambia su rol o emite contraseña temporal, el sistema shall revocar sus sesiones y exigir cambio al ingresar (`AD-14`).
- **E01-REQ-22 (OKR-1) — Registro trazable de captura y fallos:** El sistema shall guardar en cada pedido su primer tiempo estimado, autor, hora y resultado OSRM para respaldar `KR-1.1` (`INV-13`).

## Rules, edge cases and failure modes

| Caso | Comportamiento del producto |
|---|---|
| Autocompletado y domicilios previos | Al elegir un cliente existente, lista sus puntos de entrega verificados previos; al seleccionar uno, coloca el pin en el mapa. |
| Ajuste de pin en domicilio guardado | Mover el pin antes de guardar actualiza las coordenadas del punto de entrega guardado del cliente, sin alterar los pedidos históricos ya guardados. |
| Validación de pin (`AD-12`) | Deshabilita envío durante la consulta OSRM; solo `ruta disponible` habilita guardar y devuelve primer ETA. `fuera de cobertura` bloquea con pin editable; `ruteo no disponible` bloquea y registra incidente operativo. |
| Error al guardar formulario | Conserva los campos capturados y muestra el error debajo del formulario sin recargar la página (según [EXPERIENCE.md](../../ux-system-geokontrol/EXPERIENCE.md#state-patterns)). |
| Segundo pedido del mismo día | Al detectar un pedido activo del cliente creado hoy, muestra aviso de entrega conjunta sugerida antes de conocer el destino; si el destino final es el mismo punto, permite asociarlos; si es distinto, los separa sin agrupar. |
| Repetición de folio ERP | Un mismo folio admite múltiples pedidos activos para entregas parciales (`OQ-3`). |
| Edición posterior al guardado | En `capturado`, permite editar todo excepto domicilio de entrega y pin. Una vez asignado en `E02`, bloquea toda edición desde mostrador. |
| Error en domicilio o pin ya guardado | Se debe cancelar el pedido (directo si es `capturado`; solicitando al supervisor si ya está asignado) y capturar uno nuevo desde cero. |
| Cancelación directa vs. solicitada | En `capturado`, el vendedor pasa el pedido directo a `cancelado` con aviso informativo al supervisor. Si ya está asignado, pasa a `cancelación solicitada` (no `cancelado`) con notificación inmediata al supervisor para que concluya y reorganice. |
| Centro de distribución sin configurar o cambiado | Si no hay centro de distribución configurado al arrancar, `E01` bloquea la validación de pedidos hasta que el administrador lo fije; cambiarlo afecta solo a cálculos futuros, nunca a pedidos ya guardados. |
| Acceso por URL no autorizada | El sistema oculta vistas fuera del rol y redirige accesos por URL directa a la vista inicial del rol (`AD-14`, [EXPERIENCE.md](../../ux-system-geokontrol/EXPERIENCE.md#state-patterns)). |
| Administración de cuentas | Primer `administrador` sembrado por CLI; no se puede desactivar ni degradar al último `administrador` activo; baja, cambio de rol o reseteo revoca sesiones activas al instante y marca cambio obligatorio (`must_change_password`). |

```mermaid
stateDiagram-v2
  [*] --> capturado : Pin con ruta disponible
  capturado --> capturado : Edita datos (sin domicilio/pin)
  capturado --> cancelado : Vendedor cancela directo
  capturado --> asignado : Supervisor asigna en E02
  asignado --> cancelacion_solicitada : Vendedor solicita cancelar
  cancelacion_solicitada --> cancelado : Supervisor concluye en E02
```

## Instrumentation

- **Habilitador de `OKR-1 / KR-1.1` (banda `Good` ≤ 2 min en consulta del dueño):** Cada pedido guardado persiste su punto de entrega verificado, la referencia del centro de distribución vigente y el primer tiempo estimado calculado por OSRM en el backend. No se cronometra a vendedores ni a supervisores.
- **Bitácora de validación y fallas (`AD-12`):** Registro de cada validación OSRM con su resultado (`ruta disponible`, `fuera de cobertura`, `ruteo no disponible`) y alta automática de incidente operativo cuando OSRM no esté disponible.
- **Trazabilidad de actos manuales:** Cada creación, edición de datos, solicitud de cancelación, cancelación directa y cambio administrativo de cuenta guarda `autor_id` (desde la sesión opaca) y marca de tiempo UTC (`AD-14`).

## Seams

| Lado externo / épica | Qué cruza | Quién manda | Qué pasa si no está disponible |
|---|---|---|---|
| ERP de la empresa | Folio de venta (remisión/ticket o factura) como clave externa no única | ERP en la empresa; Geokontrol solo referencia el folio | Captura manual de folio en Geokontrol; sin integración en línea en v1 |
| Google Maps Platform | Mapa visual para colocar/ajustar el pin del pedido y del centro de distribución | Google para el mapa; Geokontrol para las coordenadas validadas | Sin mapa visual no se fijan pines nuevos (se mantiene operativa la reutilización de puntos ya guardados o reintento) |
| OSRM (red interna) | Validación vial del pin desde el centro de distribución y primer ETA | Backend de Geokontrol (`INV-11`, `AD-13`) | Respuesta explícita `ruteo no disponible`, incidente registrado y bloqueo de guardado (`AD-12`) |
| `E02: Agrupación y asignación` | Pedidos `capturado`, vínculo de entrega conjunta sugerida (mismo punto), centro de distribución y estado `cancelación solicitada` | `E01` entrega pedidos validados y centro de distribución; `E02` asigna, bloquea edición y concluye cancelaciones | `E01` opera independiente hasta estado `capturado` |

## Changes to the parent

Cambios aplicados en línea al [PRD de la iniciativa](../../prd-geokontrol/prd-geokontrol.md) (`updated: "2026-12-07"`, confirmados por el usuario; sin cambios a invariantes `INV-1..INV-21`, OKRs ni decisiones `AD-1..AD-14`):

- **`E01` en `Epic map`:** precisa que el centro de distribución lo configura el `administrador`, que mover el pin de un domicilio guardado actualiza ese punto sin alterar pedidos históricos, que los envíos del mismo día a domicilios distintos se gestionan por separado y que un pedido ya asignado bloquea toda edición desde mostrador.
- **`E02` en `Epic map`:** hereda el bloqueo total de edición desde mostrador tras asignar y la separación de pedidos del mismo día cuando van a domicilios distintos.
- **`E05` en `Epic map`:** registra que el cierre automático ocurre al regresar al corralón y que conviene visibilizar envíos/viajes que permanecen abiertos tras cierto tiempo (sin medir rapidez del supervisor al cerrar).
- **Nota para Sofía (`bmad-agent-po`):** al abrir `E02` y `E05`, sincronizar esas notas en sus tickets (`epic-agrupacion-y-asignacion.md` y `epic-seguimiento-en-vivo.md`).

## Chunky story slice map

| Historia | Resultado verificable de punta a punta | Pasos de jornada (`E01-UJ-N`) |
|---|---|---|
| **E01-S1 — Sesión segura, cuentas y centro de distribución** | El `administrador` (sembrado por CLI sobre la semilla de monorepo, Docker Compose, PostgreSQL y sesión opaca) administra cuentas por rol, reseteos temporales, datos de empresa y el pin del centro de distribución, aislando vistas por rol. | `E01-UJ-5` (1–3), `E01-UJ-1` (1) |
| **E01-S2 — Captura de pedido con pin verificado y primer ETA** | El `vendedor` captura los 8 campos del pedido, fija el pin en Google Maps, valida el pin vía backend en OSRM desde el centro de distribución (bloqueando sin cobertura o falla con incidente) y guarda en `capturado` con su primer ETA. | `E01-UJ-1` (1, 2, 5, 6) |
| **E01-S3 — Autocompletado, historial de pines y entrega conjunta** | El `vendedor` autocompleta clientes, reutiliza o actualiza el pin de un domicilio guardado sin tocar pedidos históricos, ve el aviso de pedido previo del día y asocia entrega conjunta solo si comparten domicilio. | `E01-UJ-1` (3, 4), `E01-UJ-2` (1–4) |
| **E01-S4 — Corrección de captura y cancelación en mostrador o solicitada** | El `vendedor` edita campos permitidos en `capturado`, cancela directo con aviso en tablero o, si ya está asignado en `E02`, queda bloqueado para edición y dispara `cancelación solicitada` inmediata al supervisor. | `E01-UJ-3` (1–3), `E01-UJ-4` (Flujo A, Flujo B) |

### 100% REQ Coverage Matrix

| Requisito / Invariante | Historia dueña |
|---|---|
| `E01-REQ-01` — Captura de campos del pedido | `E01-S2` |
| `E01-REQ-02` — Autocompletado de clientes previos | `E01-S3` |
| `E01-REQ-03` — Reutilización y ajuste de pin previo | `E01-S3` |
| `E01-REQ-04` — Actualización del punto sin alterar históricos | `E01-S3` |
| `E01-REQ-05` — Validación vial en backend | `E01-S2` |
| `E01-REQ-06` — Rechazo por cobertura o indisponibilidad | `E01-S2` |
| `E01-REQ-07 (OKR-1)` — Persistencia única y primer ETA | `E01-S2` |
| `E01-REQ-08` — Aviso de pedido previo del mismo día | `E01-S3` |
| `E01-REQ-09` — Asociación por mismo domicilio | `E01-S3` |
| `E01-REQ-10` — Separación por domicilio distinto | `E01-S3` |
| `E01-REQ-11` — Edición permitida en estado capturado | `E01-S4` |
| `E01-REQ-12` — Bloqueo de ubicación tras guardar | `E01-S4` |
| `E01-REQ-13` — Bloqueo total de pedido asignado | `E01-S4` |
| `E01-REQ-14` — Cancelación directa sin asignar | `E01-S4` |
| `E01-REQ-15` — Solicitud de cancelación en pedido asignado | `E01-S4` |
| `E01-REQ-16` — Autenticación con sesión opaca | `E01-S1` |
| `E01-REQ-17` — Aislamiento de permisos por rol | `E01-S1` |
| `E01-REQ-18` — Configuración de empresa y centro de distribución | `E01-S1` |
| `E01-REQ-19` — Gestión de cuentas y roles | `E01-S1` |
| `E01-REQ-20` — Resguardo del último administrador activo | `E01-S1` |
| `E01-REQ-21` — Revocación inmediata y contraseña temporal | `E01-S1` |
| `E01-REQ-22 (OKR-1)` — Registro trazable de captura y fallos | `E01-S2` |
| `INV-11` — Ruteo solo por el backend | `E01-S2` |
| `INV-12` — Pin capturado una vez | `E01-S2`, `E01-S3` |
| `INV-13` — ETA y alertas en el backend | `E01-S2` |
| `INV-15` — Aislamiento por empresa | `E01-S1` |

Cobertura: 22/22 requisitos, 2/2 requisitos `(OKR-1)` y 4/4 invariantes vinculantes cubiertos (0 elementos sin historia).

## Open questions

Ninguna pregunta abierta bloquea el inicio de `E01`.

### Detalles diferidos a otras épicas

- **Para `E05: Seguimiento en vivo` (y visibilidad en `E02`):** Los envíos/viajes se cierran solos cuando la unidad regresa al almacén por ubicación, y el supervisor entra en acción solo si no se cierran; definir después de cuánto tiempo un envío o viaje abierto debe alertar al supervisor como excepción (sin medirle rapidez al supervisor al cerrar).
- **Para `E02: Agrupación y asignación`:** Definir la mecánica de reorganización de paradas en consola cuando un pedido asignado pasa a `cancelación solicitada` desde mostrador.
