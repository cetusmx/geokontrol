---
type: epic
title: "E01: Pedido con pin verificado"
parent: initiative-geokontrol
covers: [CAP-1]
okrs: [OKR-1]
invariants: [INV-11, INV-12, INV-13, INV-15]
sources:
  - "_bmad-output/initiative-geokontrol/initiative-geokontrol.md"
  - "_bmad-output/initiative-geokontrol/prd-geokontrol/prd-geokontrol.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-pedido-con-pin-verificado/prd-epic-pedido-con-pin-verificado/prd-epic-pedido-con-pin-verificado.md"
companions:
  - "_bmad-output/initiative-geokontrol/tickets/epic-pedido-con-pin-verificado/prd-epic-pedido-con-pin-verificado/prd-epic-pedido-con-pin-verificado.md"
  - "_bmad-output/initiative-geokontrol/arch-spine-geokontrol/arch-spine-geokontrol.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-pedido-con-pin-verificado/arch-epic-pedido-con-pin-verificado/arch-epic-pedido-con-pin-verificado.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-pedido-con-pin-verificado/arch-epic-pedido-con-pin-verificado/contract.yaml"
  - "_bmad-output/initiative-geokontrol/tickets/epic-pedido-con-pin-verificado/ux-epic-pedido-con-pin-verificado/ux-epic-pedido-con-pin-verificado.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-pedido-con-pin-verificado/ux-epic-pedido-con-pin-verificado/EXPERIENCE.md"
  - "_bmad-output/initiative-geokontrol/ux-system-geokontrol/DESIGN.md"
after: []
refined: true
status: done
risk: high
---

# E01: Pedido con pin verificado

## Description

El vendedor en mostrador captura cada pedido con el cliente delante (folio del ERP, fecha probable, cliente, domicilio, referencias opcional, teléfono, horarios y observaciones opcional), reutiliza o ajusta domicilios verificados del cliente y obtiene el primer tiempo estimado desde el centro de distribución vía OSRM en el backend ([PRD de la épica](prd-epic-pedido-con-pin-verificado/prd-epic-pedido-con-pin-verificado.md)). Como épica de arranque sobre la [Espina de arquitectura](../../arch-spine-geokontrol/arch-spine-geokontrol.md), incluye la semilla del monorepo, `docker-compose`, PostgreSQL, OSRM, la sesión opaca con cuatro roles web (`AD-14`) y la consola del administrador para cuentas, datos de empresa y pin del centro de distribución.

## Outcome

El vendedor registra cada pedido con un punto de entrega georreferenciado una sola vez y su primer tiempo estimado desde el centro de distribución sin exponer el servicio de ruteo (CAP-1, OKR-1).

## OKRs

| ID | Measure | Baseline | Passable | Good | Excellent | How Measured | Owning Stories |
|---|---|---|---|---|---|---|---|
| OKR-1 / KR-1.1 | Tiempo para responder qué pasó en un viaje (habilitador: referencia inicial de tiempo estimado al capturar pedido) | Imposible sin llamar | ≤ 10 min | ≤ 2 min | ≤ 30 s | Prueba cronometrada semanal sobre cinco viajes al azar | E01-S2 |

## Invariants

- **INV-11 — Ruteo solo por el backend:** Solo el backend shall consultar el servicio de ruteo.
- **INV-12 — Pin capturado una vez:** El sistema shall persistir las coordenadas de un punto de entrega una sola vez, sin volver a geocodificarlas en cada despacho.
- **INV-13 — ETA y alertas en el backend:** El backend shall calcular el tiempo estimado y las alertas de demora, nunca el dispositivo.
- **INV-15 — Aislamiento por empresa:** El sistema shall limitar cada consulta a los datos de una sola empresa.

## Requirements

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
- **E01-REQ-11 — Edición permitida en estado capturado:** WHILE el pedido está en `capturado`, el sistema shall permitir al vendedor editar folio, fecha, cliente, referencias, teléfono, horarios y observaciones con autor y hora.
- **E01-REQ-12 — Bloqueo de ubicación tras guardar:** El sistema shall bloquear la edición de domicilio y pin en todo pedido ya guardado.
- **E01-REQ-13 — Bloqueo total de pedido asignado:** WHILE el pedido está asignado a una unidad, el sistema shall bloquear toda edición del vendedor sobre el pedido.
- **E01-REQ-14 — Cancelación directa sin asignar:** WHILE el pedido está en `capturado`, WHEN el vendedor lo cancela, el sistema shall pasarlo a `cancelado` y publicar aviso en tablero.
- **E01-REQ-15 — Solicitud de cancelación en pedido asignado:** WHILE el pedido está asignado, WHEN el vendedor solicita cancelarlo, el sistema shall pasarlo a `cancelación solicitada` y notificar de inmediato al supervisor.
- **E01-REQ-16 — Autenticación con sesión opaca:** El backend shall autenticar cuentas web por `username` y contraseña con cookie `HttpOnly`, expiración de 12 horas por inactividad y tope de 7 días (`AD-14`).
- **E01-REQ-17 — Aislamiento de permisos por rol:** El backend shall restringir cada operación de E01 a su rol autorizado (`vendedor` en mostrador y `administrador` en cuentas y empresa) (`AD-14`).
- **E01-REQ-18 — Configuración de empresa y centro de distribución:** El sistema shall permitir al administrador actualizar datos de la empresa (`AD-1`) y fijar el punto del centro de distribución para OSRM.
- **E01-REQ-19 — Gestión de cuentas y roles:** El sistema shall permitir al administrador crear cuentas con `username` único y rol fijo (`vendedor`, `supervisor`, `dueño`, `administrador`), sembrando el primero por CLI (`AD-14`).
- **E01-REQ-20 — Resguardo del último administrador activo:** IF el administrador intenta desactivar o cambiar de rol al último administrador activo, THEN el sistema shall rechazar la operación.
- **E01-REQ-21 — Revocación inmediata y contraseña temporal:** WHEN el administrador desactiva una cuenta, cambia su rol o emite contraseña temporal, el sistema shall revocar sus sesiones y exigir cambio al ingresar (`AD-14`).
- **E01-REQ-22 (OKR-1) — Registro trazable de captura y fallos:** El sistema shall guardar en cada pedido su primer tiempo estimado, autor, hora y resultado OSRM para respaldar `KR-1.1` (`INV-13`).

## Story Coverage Matrix

| Story | Chunky Vertical Slice | Requirements Covered | Binding Invariants | OKRs Moved |
|---|---|---|---|---|
| **E01-S1 (1)** | Sesión segura, cuentas y centro de distribución | E01-REQ-16, E01-REQ-17, E01-REQ-18, E01-REQ-19, E01-REQ-20, E01-REQ-21 | INV-15 | — |
| **E01-S2 (2)** | Captura de pedido con pin verificado y primer ETA | E01-REQ-01, E01-REQ-05, E01-REQ-06, E01-REQ-07, E01-REQ-22 | INV-11, INV-12, INV-13 | OKR-1 |
| **E01-S3 (3)** | Autocompletado, historial de pines y entrega conjunta | E01-REQ-02, E01-REQ-03, E01-REQ-04, E01-REQ-08, E01-REQ-09, E01-REQ-10 | INV-12 | — |
| **E01-S4 (4)** | Corrección de captura y cancelación en mostrador o solicitada | E01-REQ-11, E01-REQ-12, E01-REQ-13, E01-REQ-14, E01-REQ-15 | INV-12, INV-15 | — |

## Done when

- El `administrador` (sembrado el primero por CLI en `infra/`) administra cuentas con cuatro roles fijos (`vendedor`, `supervisor`, `dueño`, `administrador`), revoca sesiones al desactivar/cambiar rol/emitir contraseña temporal (`must_change_password`), protege al último administrador activo y fija el pin del centro de distribución sobre monorepo, PostgreSQL, OSRM y sesión opaca verificados (`AD-1`, `AD-7`, `AD-14`, `INV-15`).
- Un `vendedor` autenticado captura los 8 campos del pedido, reutiliza o actualiza domicilios verificados sin alterar pedidos históricos y recibe el primer tiempo estimado desde el centro de distribución sin exponer OSRM al navegador (`INV-11`, `INV-12`, `INV-13`, `OKR-1 / KR-1.1`).
- Al detectar pedidos activos del cliente en el día, el vendedor puede vincular entrega conjunta sugerida solo cuando comparten punto de entrega.
- El sistema distingue `ruta disponible`, `fuera de cobertura` y `ruteo no disponible`, guardando únicamente pines con ruta disponible y registrando incidente solo por indisponibilidad (`AD-12`).
- El pedido permite corregir datos permitidos (nunca domicilio ni pin) en `capturado` y cancelar directo a `cancelado` con aviso en tablero; una vez asignado en E02, bloquea toda edición y convierte la cancelación en `cancelación solicitada` inmediata al supervisor.

## Boundaries

- Non-goal: No replica cobros ni facturación del ERP; solo guarda el folio como clave externa no única.
- Non-goal: No agrupa pedidos en paradas, asigna unidades u operadores ni mide rapidez de atención de vendedores o supervisores (`epic-agrupacion-y-asignacion`).
- Non-goal: No envía avisos por SMS, correo o push fuera del tablero web (`D-8`).
- Touch point: ERP de la empresa — provee el folio de venta como clave externa; owner: `epic-pedido-con-pin-verificado`.
- Touch point: Google Maps Platform — mapa visual para captura del pin del pedido y centro de distribución; owner: `epic-pedido-con-pin-verificado`.
- Touch point: Servicio de ruteo autoalojado (OSRM) — validación vial y primer ETA interno (`AD-13`); owner: `epic-pedido-con-pin-verificado`.
- Touch point: `epic-agrupacion-y-asignacion` (E02) — consume pedidos `capturado`, vínculo de entrega conjunta sugerida, pin del centro de distribución y estado `cancelación solicitada`.

## References

- [parent — _bmad-output/initiative-geokontrol/initiative-geokontrol.md, section Capabilities]
- [prd — _bmad-output/initiative-geokontrol/prd-geokontrol/prd-geokontrol.md, section Epic map (E01)]
- [prd-epic — _bmad-output/initiative-geokontrol/tickets/epic-pedido-con-pin-verificado/prd-epic-pedido-con-pin-verificado/prd-epic-pedido-con-pin-verificado.md, section Requirements]
- [architecture — _bmad-output/initiative-geokontrol/arch-spine-geokontrol/arch-spine-geokontrol.md, section Invariants and decisions (AD-1, AD-7, AD-11, AD-12, AD-13, AD-14)]
- [arch-epic — _bmad-output/initiative-geokontrol/tickets/epic-pedido-con-pin-verificado/arch-epic-pedido-con-pin-verificado/arch-epic-pedido-con-pin-verificado.md, section Invariants and decisions (AD-15..AD-19)]
- [contract — _bmad-output/initiative-geokontrol/tickets/epic-pedido-con-pin-verificado/arch-epic-pedido-con-pin-verificado/contract.yaml, section endpoints]
- [ux-epic — _bmad-output/initiative-geokontrol/tickets/epic-pedido-con-pin-verificado/ux-epic-pedido-con-pin-verificado/ux-epic-pedido-con-pin-verificado.md, section Screens and IA]
- [experience — _bmad-output/initiative-geokontrol/tickets/epic-pedido-con-pin-verificado/ux-epic-pedido-con-pin-verificado/EXPERIENCE.md, section Key Flows]
- [design — _bmad-output/initiative-geokontrol/ux-system-geokontrol/DESIGN.md, section Colors and Components]

## Notes

- Decision: 2026-12-06 — OQ-3 resuelta por el dueño: anulación en ERP se refleja cancelando el pedido en Geokontrol (estado `cancelado`, conservando registro; nuevo folio en ERP implica nueva captura); folio no único para entregas parciales y corregible por error de captura, mientras error de ubicación exige cancelar y recapturar; vendedor cancela directo solo en estado `capturado` (aviso en tablero al supervisor sin intervención) y solicita cancelación al supervisor si ya está asignado. Además, E01 incorpora historial de puntos verificados por cliente y vista/vínculo de pedidos del mismo cliente en el día al mismo punto como entrega conjunta sugerida.
- Decision: 2026-12-06 — OQ-13 / A-4 resuelta por el dueño y el arquitecto (D-11 / AD-14): sesión opaca en PostgreSQL (`HttpOnly`, `SameSite=Lax`, `Secure`, 12 h *sliding* / 7 días tope, revocación instantánea por baja/cambio de rol/reseteo); `username` + hash `scrypt` (o `argon2id`); cuatro roles web fijos y separados (`vendedor` exclusivo para captura/edición/cancelación en E01, `supervisor` operación E02/E03-mostrador/E04/E05/E07, `dueño` solo lectura operativa y auditoría E05/E06/E08, `administrador` gestión de cuentas, roles, reseteo temporal con `must_change_password` y datos de empresa AD-1 sin permisos operativos ni de auditoría y protegido contra desactivar al último administrador activo; primer administrador sembrado por CLI en `infra/`).
- Decision: 2026-12-07 — Adoptado `prd-epic-pedido-con-pin-verificado.md` (`v1.2.0`, `status: final`) con 22 requisitos EARS (`E01-REQ-01`..`22`) y mapa de 4 historias (`E01-S1`..`E01-S4`), sin preguntas abiertas bloqueantes para E01; ajustes heredados para `E02` y `E05` registrados en `Changes to the parent` para sincronizar al abrir esas épicas.
- Decision: 2026-12-07 — Adoptados `arch-epic-pedido-con-pin-verificado.md` + `contract.yaml` (`AD-15..AD-19`) y `ux-epic-pedido-con-pin-verificado.md` + `EXPERIENCE.md` + 3 mockups promovidos (`status: final`). Prevalecen `E01 EXPERIENCE.md` (barra lateral colapsable `205px` del administrador y `/admin/empresa` `42%/58%`; sincronizar `ux-system-geokontrol/EXPERIENCE.md` diferido) y `contract.yaml` / `arch-epic` sobre detalles ilustrativos de los prototipos HTML (sin polilínea OSRM en E01, `CompanySettings` con `legalName`/`tradeName`/`rfc`/`phone`/`addressText`, campo `reason` opcional en cancelación y etiqueta `"Asignado a reparto · Solo lectura"`).
- Decision: 2026-12-07 — Corte y orden secuencial aprobado por el usuario (`1 -> 2 -> 3 -> 4`, con riesgos `high, high, medium, medium`): la historia 2 depende de la base/sesión/centro de distribución de la historia 1 (`after = [1]`), la historia 3 extiende la captura/validación de la historia 2 (`after = [2]`), y la historia 4 se encadena tras la historia 3 (`after = [3]`) para serializar cambios compartidos en `/mostrador` y el módulo `comercial`.
- Decision: 2026-12-07 — Supuestos técnicos confirmados por el usuario: (1) contraseña de al menos 10 caracteres distinta a la temporal; (2) vistas mínimas con cierre de sesión en `/despacho` y `/analisis` para cuentas `supervisor`/`dueño` en E01 y shell mínimo en `/mostrador` en historia 1; (3) pestaña completa `Pedidos del día` en historia 4 mientras la historia 2 se enfoca en captura y primer ETA; (4) índice `pg_trgm` para autocompletado de clientes; (5) centro inicial del mapa por variable de entorno antes de fijar el centro de distribución.
- Decision: 2026-12-08 (vía ligera post-cierre E01) — Se habilita vista previa efímera de ruta OSRM (`routeGeometry` en `validate-pin`, sin persistencia en BD) + `fitBounds` tras validar pin en `/mostrador` para detectar confusiones entre localidades/calles homónimas, más prellenado sobrescribible desde `PlaceAutocompleteElement` con zoom calle (`AD-19`, `E01-UJ-1`), manteniendo intacta la separación `INV-10` para ruta planeada de viajes en `E02`.
