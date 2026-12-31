---
title: "Geokontrol — Espina de arquitectura"
template: arch-spine
label: "Architecture Spine"
status: final
created: "2026-12-05"
updated: "2026-12-27"
sources:
  - "_bmad-output/initiative-geokontrol/prd-geokontrol/prd-geokontrol.md"
  - "_bmad-output/architecture-geokontrol/decisiones-tecnicas.md"
  - "AGENTS.md"
---

# Geokontrol — Espina de arquitectura

## Table of Contents

- [Context and inherited invariants](#context-and-inherited-invariants)
- [Coupling radar](#coupling-radar)
- [Design paradigm and boundaries](#design-paradigm-and-boundaries)
- [Invariants and decisions](#invariants-and-decisions)
- [Consistency conventions](#consistency-conventions)
- [Stack](#stack)
- [Structural seed and operations](#structural-seed-and-operations)
- [Contract index](#contract-index)
- [Capability map](#capability-map)
- [Explicitly deferred decisions](#explicitly-deferred-decisions)

## Context and inherited invariants

Lo leen quienes construyan E01 a E08. Se apoya en el [PRD de la iniciativa](../prd-geokontrol/prd-geokontrol.md) y en el [registro de decisiones técnicas](../../architecture-geokontrol/decisiones-tecnicas.md); no repite el argumento de negocio ni reabre la cadena de hardware.

La operación que el sistema debe sostener: 20 unidades, unos 40 viajes diarios, uno a tres pedidos por viaje, en un radio de 100 km con ciudad, poblados satélite y carretera sin cobertura. La flota arranca por etapas: 10, luego 10, y los últimos 20 según la evaluación de la puerta.

**Bandas que la arquitectura no puede violar**

| Key result | Passable | Good | Lo que exige de la arquitectura |
|---|---|---|---|
| Tiempo para responder por un viaje (KR-1.1) | ≤ 10 min | ≤ 2 min | Consultas por viaje ya calculadas; nada de reprocesar historia al abrir la pantalla |
| Viajes con telemetría y eventos completos (KR-1.2) | 70 % | 90 % | Ingesta sin pérdida y veredicto de continuidad confiable |
| Comparación mensual de consumo (KR-2.1) | Una unidad, un mes | Todas las unidades con rastreador | Atribución por reparto guardada, no recalculada a mano |
| Decisiones con efecto medido (KR-2.2) | Una | Tres | Historial comparable entre periodos |
| Unidades reportando (KR-3.1) | 80 % | 95 % | Estado de dispositivo propio, no inferido del último punto |
| Noches en corralón (KR-3.2) | 90 % | 98 % | Geocerca de corralón evaluada sobre telemetría, con hora de origen |

**Invariantes heredados.** Se citan por apodo e ID; su texto vive en el [PRD](../prd-geokontrol/prd-geokontrol.md#invariants) y no se reescribe aquí: fuente declarada (INV-1), hora por fuente (INV-2), aviso de arranque (INV-3), el arribo no mueve el estado (INV-4), cierre trazable (INV-5), puntos atrasados sin ruido (INV-6), consumo como reparto (INV-7), evidencia con canal (INV-8), métrica incompleta marcada (INV-9), ruta planeada intacta (INV-10), ruteo solo por el backend (INV-11), pin capturado una vez (INV-12), ETA y alertas en el backend (INV-13), cola offline (INV-14), aislamiento por empresa (INV-15), firma inmutable (INV-16), punto inmutable (INV-17), sin fechas retroactivas (INV-18), se corrige la persona (INV-19), retención de tres años (INV-20). `INV-21` se retiró el 2026-12-08: cada viaje sale y vuelve al centro.

**Decisiones técnicas heredadas.** Localizador FMC130 variante MCIB0 (D-1), Traccar con búfer corto (D-2), normalizador único en Node.js (D-3), Traccar autoalojado en contenedor propio (D-4), ingesta push más barrido idempotente (D-5), falla del puente con recuperación y nunca descarte (D-6), SIM de 100 MB con reporte 60/300 s (D-7), aviso solo por tablero (D-8), una instalación por empresa (D-9), extracto de OSRM propio con calendario mensual (D-10), sesión opaca en PostgreSQL y cuatro roles web separados (D-11). Todas son contratos de entrada: la arquitectura no las rediscute.

**Cambio de alcance confirmado el 2026-12-06.** La venta a otra distribuidora no se resuelve con multiempresa en la base: **cada empresa vive en su propio VPS**. A-9 queda cerrada con esa respuesta y deja de ser una pregunta de modelo de datos.

**Estado de arquitectura (2026-12-26).** `E03` quedó en `done` con retrospectiva `accepted-with-open-items`; su stack móvil está fijado por `AD-93` (`Expo SDK 58`, `expo 58.1.5`, `React Native 0.88.2`, `React 19.3.0`) y su extensión aditiva de `PATCH /api/v1/dispatch/trips/:id/crew` quedó incorporada al contrato de `E02` `v1.1.0` (`AD-90`, migración `202612260004`). El 2026-12-26 se incorporaron las decisiones del dueño de costura E03/E05/E02 y salida contractual de errores permanentes de cola: contrato `E03` `v1.3.0`, contrato `E02` `v1.2.0`, `AD-85`/`AD-86`/`AD-89`/`AD-90` enmendadas, migración aditiva `202612260007_mobile_discard_items_audit.sql` (40 migraciones hasta `0007`), cierre sugerido con la compuerta completa de `E05` reutilizando `hasCorralonExit` sin tercer camino de cierre, `TRIP_CREW_NO_CHANGE` sin evento y descarte por elemento con reemplazo auditado sin descarte silencioso; sin cambio de reglas de `E05` ni de `E08`. La deuda abierta de `E03`/`E02`/`E05`/`E08` vive en `_bmad-output/backlog/` y `_bmad-output/initiative-geokontrol/deferred-work.md`. El 2026-12-27 se incorporó el diseño y contrato de `E06` (`arch-epic-comparacion-historica.md` y `contract.yaml` v1.0.0, `AD-96`..`AD-105`): el módulo `análisis` suma periodo mensual calendario en `America/Mexico_City` por `operational_date`, cierre automático por congelamiento o ventana de reconciliación, informe mensual inmutable, decisiones de gerencia con auditoría y exportación/impresión auditadas; lee sin recalcular `E04`, `E05`, `E07` y `E08` y no llama a OSRM; migración propuesta `202612270001` (no aplicada, 40 aplicadas hasta `202612260007`); `E06-OQ-09`/`E06-OQ-10` siguen con propuesta pendiente de firma del dueño.

## Coupling radar

Señales que atraviesan más de una épica y que un constructor aislado resolvería distinto. No son tablas ni endpoints: son reglas compartidas.

| Señal | Dónde aparece | Qué obliga |
|---|---|---|
| Fuente declarada en cada punto | INV-1, E05, E07 | El punto guarda su procedencia y la lectura puede preferir una fuente sin borrar la otra |
| Orden por hora de origen | INV-2, INV-6, E05 | La línea de tiempo ordena por hora del equipo, no por hora de llegada al servidor |
| Cierre único con reconciliación tardía | E05, E06, E08 | Un viaje cerrado sigue aceptando puntos; el veredicto se recalcula y la comparación espera |
| Veredicto de continuidad como puerta | KR-1.2, E04, E06, E08 | El umbral vive en un solo lugar (OQ-14) y todas las métricas lo consultan |
| Geocerca como evidencia, no estado | INV-4, E05 | El arribo se registra y no mueve el pedido; la salida del corredor alerta sin cerrar |
| Cierre manual como acto del supervisor | INV-3, INV-5, OQ-4 | Autor y hora en todo acto manual; ninguna métrica incompleta culpa al operador |
| La unidad como sujeto | D-5, E04, E05, E08 | El equipo y el operador son procedencia, nunca llave del dato operativo |
| Identidad generada en el cliente | INV-14, E03 | El evento de campo se identifica antes de sincronizar, para que el reintento no lo duplique |
| Corrección de tripulación con veredicto no congelado | E02, E03, E05 | `PATCH /crew` acepta `cerrado` solo si `trip_verdicts.frozen_at IS NULL`; `dispatch_events` es append-only (`202612260004`); la evidencia de entrega no se reescribe y el operador se lee de la tripulación vigente; sin cambio real tras normalizar responde `409 TRIP_CREW_NO_CHANGE` sin evento (AD-90, 2026-12-26) |
| Cola sin descarte silencioso y errores permanentes | E03, E05 | La app conserva todo elemento en error permanente (`CLOSE_SIGNAL_TIME_IN_FUTURE`, `SYNC_ITEM_ID_CONFLICT`, `SYNC_ITEM_INVALID_PAYLOAD`, eventos S2) hasta una instrucción explícita `scope='elemento'` del supervisor (autor, hora, motivo, id/tipo), entregada en canje/route-sheet/sync, con acuse por elemento y reemplazo UUIDv7 auditado; transitorios reintentan sin ofrecer descarte; migración `202612260007` (AD-85/AD-86, 2026-12-26) |
| Evidencia de entrega opcional para E08 | E03, E08 | `delivery_event_analysis_v` queda lista desde E03; `builder.ts` de E08 sigue con `deliveryEvent=null` hasta el ticket de backlog de `E08-REQ-26` |

## Design paradigm and boundaries

**Monolito modular, un despliegue, contextos por capacidad.** Node.js con módulos de dominio separados por carpeta y por esquema lógico; un solo artefacto desplegable y una sola base de negocio (el búfer de Traccar es una instancia aparte y desechable). No hay microservicios: con 40 unidades y una persona operando, la red entre servicios es un costo sin beneficio.

**La unidad es el agregado raíz operativo.** Todo lo que se mide cuelga de ella: viaje, punto, consumo, alerta. La geocerca no le pertenece —se define por ruta o por sitio y la unidad solo se evalúa contra ella— y el viaje es una ventana sobre la unidad, no su dueño. Esto ya está en el registro (el punto pertenece a la unidad) y aquí se eleva a regla de diseño.

**La telemetría es append-only; todo lo demás es consulta.** Los puntos entran y no se corrigen (INV-17). Lo que se deriva de ellos —posición viva, veredicto, comparaciones— se materializa para leerse rápido y se recalcula cuando llega historia atrasada.

**Contextos y dirección de dependencia.** Los módulos se llaman en una sola dirección; el dominio no conoce HTTP, ni la base, ni el mapa.

```mermaid
flowchart TD
  W["Web: ventas, despacho, monitoreo"] --> API["API HTTP (backend)"]
  M["App del operador"] --> API
  API --> C["Comercial: pedidos y pin"]
  API --> D["Despacho: viajes y asignación"]
  API --> T["Telemetría: ingesta y consulta"]
  API --> F["Combustible: cargas y tramos"]
  API --> V["Dispositivos: alta y salud"]
  API --> R["Análisis: comparaciones y veredicto"]
  C --> DB[("PostgreSQL")]
  D --> DB
  T --> DB
  F --> DB
  V --> DB
  R --> DB
  API --> OSRM["OSRM (red interna)"]
  TR["Traccar (contenedor propio)"] --> T
  EQ["Equipos en las unidades"] --> TR
  T --> MAP["Proyección: posición viva"]
  MAP --> W
```

**Autenticación, tenencia y auditoría.** Una empresa por instalación (AD-1), así que no hay filtro de empresa en las consultas: el límite es el despliegue. Los roles web con sesión opaca en PostgreSQL son `vendedor`, `supervisor`, `dueño` y `administrador` (AD-14, D-11); el operador no tiene cuenta (AD-5) y el cliente final firma sin cuenta. Todo acto manual —capturar o cancelar un pedido, cerrar un viaje, corregir tripulación, capturar eventos de mostrador— guarda `autor_id` derivado de la sesión y hora (INV-3, INV-5, INV-19).

**Ganchos de medición.** KR-3.1 se lee del estado de dispositivo que escribe el ingestor, no del último punto. KR-1.2 se lee del veredicto guardado al cerrar y al reconciliar. KR-1.1 es una prueba cronometrada sobre la pantalla de viaje, no una instrumentación automática.

## Invariants and decisions

### AD-1 — Una instalación por empresa

- **Binds:** all
- **Prevents:** que dos constructores metan `empresa_id` en tablas, índices y consultas «por si acaso», y que el aislamiento dependa de un `WHERE` que alguien puede olvidar.
- **Rule:** Cada empresa es un despliegue completo con su VPS, su base, su OSRM y su Traccar. La base no lleva columna de empresa y ninguna consulta filtra por ella. Los reportes de una empresa nunca cruzan el despliegue. La empresa sigue existiendo como fila única de configuración —razón social, datos de reporte—, no como llave de ninguna tabla.
- **Why:** Decisión del dueño (2026-12-06, D-9): el cliente compra una instalación, no una cuenta.
- Cumple INV-15 por construcción: toda consulta ya está limitada a los datos de una empresa porque no hay otra empresa en la base.

### AD-2 — La unidad es el sujeto del dato operativo

- **Binds:** E02, E04, E05, E07, E08
- **Prevents:** partir la historia de un camión al cambiarle el localizador, y atribuir un hecho a una persona o a un aparato cuando el sujeto real es la unidad.
- **Rule:** Todo punto, viaje, tramo de consumo y alerta se ancla a la unidad. El dispositivo es procedencia del punto; el operador es atribución del viaje. Cambiar cualquiera de los dos no crea ni divide registros de la unidad.
- **Why:** D-5 y la forma en que el dueño describe el sistema: todo gira en torno a las unidades.
- Cumple INV-17 e INV-19 sin casos especiales: los puntos no se tocan y la persona se corrige en el viaje.

### AD-3 — Un solo motor de datos

- **Binds:** all
- **Prevents:** un segundo motor para telemetría que obligue a dos respaldos, dos monitoreos y dos formas de consultar.
- **Rule:** PostgreSQL es el único motor de datos, también para telemetría; la instancia de Traccar es el mismo motor, como búfer desechable. Los puntos viven en tablas particionadas por mes y la retención de tres años se resuelve archivando particiones, no borrando filas. No se agrega una extensión de series temporales.
- **Why:** 26 millones de puntos en tres años y menos de un punto por segundo de ingreso no justifican otra pieza que operar.
- Cumple INV-20: la partición más vieja se conserva hasta cumplir los tres años (INV-20) y el plazo exacto se fija en OQ-15.

### AD-4 — La posición viva es una proyección

- **Binds:** E05
- **Prevents:** que cada refresco del mapa recorra la historia de 26 millones de puntos, y que dos pantallas muestren posiciones distintas del mismo camión.
- **Rule:** El ingestor mantiene una fila por unidad con su última posición conocida, su hora de origen y su fuente. El mapa y cualquier vista de «dónde está ahora» leen esa fila y nunca la tabla histórica. La fila solo avanza: se sobrescribe únicamente con un punto de hora de origen mayor, así que un punto atrasado actualiza la historia y no la posición viva (INV-6).
- **Why:** Con reporte cada 60 s en movimiento y cada 300 s detenido (D-7), la antigüedad del dato se juzga contra la ventana que corresponde al estado de la unidad: 90 s de silencio son una alarma con el camión andando y lo normal con el camión aparcado.
- Cumple KR-3.2: el corralón se lee de la proyección con hora de origen. KR-3.1 no se lee de aquí sino del estado de dispositivo que escribe el ingestor: un equipo puede estar mudo y la última posición seguir pareciendo fresca.

### AD-5 — El operador no tiene sesión propia

- **Binds:** E02, E03
- **Prevents:** dos fuentes de identidad para el mismo hecho —la sesión y la asignación— que se contradicen cuando alguien presta el teléfono.
- **Rule:** La app se autentica por dispositivo. La identidad del operador en una entrega viene del viaje asignado y de su corrección registrada, nunca de la sesión. Ningún permiso se deriva de la sesión del operador.
- **Why:** El dueño lo dijo sin rodeos: el sistema mide unidades, y la asignación ya dice quién iba.
- Cumple INV-19: si la tripulación se corrige, el cambio queda en el viaje con autor y hora.
- **Nota (E03, 2026-12-25):** `E03` implementó la credencial por dispositivo y el emparejamiento por código temporal; el operador sigue sin cuenta ni sesión y su identidad sale de `trips.operator_id` vigente y de `dispatch_events:crew_corrected` (`AD-90`, `E03-REQ-94`..`104`).

### AD-6 — El veredicto se guarda por viaje

- **Binds:** E04, E05, E06, E08
- **Prevents:** que el mapa, la comparación y el reporte calculen «completo» cada uno a su manera, y que el mismo viaje sea completo en una pantalla e incompleto en otra.
- **Rule:** Cada viaje guarda un veredicto de continuidad —completo, incompleto o excluido— que se recalcula al cerrar y cada vez que entra telemetría atrasada dentro del plazo de reconciliación. Toda métrica que dependa de la completitud lee ese veredicto.
- **Why:** KR-1.2 y KR-2.1 se miden con él, y OQ-14 fija un solo umbral.
- Cumple INV-9: la marca de incompleto viaja con el dato y no se re-deriva.
- **Nota (E03, 2026-12-25):** `trip_verdicts.frozen_at` es la cota que leen `E03` (mostrador y corrección de tripulación en viaje `cerrado`, `AD-90`) y `E08` (congelamiento por componentes); `E03` no escribe el veredicto ni cambia su umbral y `E08` no cambia su contrato en esta pasada.

### AD-7 — Un despliegue por compose, sin orquestador

- **Binds:** all
- **Prevents:** que la instalación de un cliente crezca a Kubernetes y que cada VPS se vuelva distinto.
- **Rule:** Cada instalación es un `docker-compose` con la API, el worker de ingesta, PostgreSQL, OSRM, Traccar y su base, y el proxy. No hay orquestador, ni cola externa, ni caché distribuida. La configuración va por variables de entorno; el esquema avanza por migraciones versionadas.
- **Why:** AD-1 multiplica las instalaciones: lo repetible importa más que lo escalable.

### AD-8 — Una sola ingesta para las tres modalidades

- **Binds:** E03, E05, E07
- **Prevents:** un camino para el localizador y otro para el teléfono, con reglas de hora, deduplicación y unidad distintas.
- **Rule:** El normalizador es el único escritor de telemetría, reciba de Traccar o de la app. Aplica la misma llave idempotente, la misma conversión de unidades y la misma regla de deduplicación. Ningún cliente escribe telemetría por su cuenta.
- **Why:** D-3 lo fijó y D-5 lo detalló; aquí se extiende al teléfono para que no nazca un segundo camino.
- Cumple INV-1, INV-2 e INV-6 en un solo lugar.
- **Nota (E03, 2026-12-25):** los puntos GPS de respaldo del teléfono entran por `normalizeAndStore` con `source='telefono'`, `identity=credential.client_id`, `unitId` del viaje y `deviceId=null`; la app nunca escribe `telemetry_points` y `E05` conserva normalizador y reglas.

### AD-9 — El mapa vivo se sirve por eventos del servidor

- **Binds:** E05
- **Prevents:** dos transportes de tiempo real para la misma pantalla y un canal de vuelta que nadie usa.
- **Rule:** El tablero consume un flujo de eventos del servidor (SSE) y el backend empuja la proyección de posición viva. La app del operador no usa el flujo: sincroniza por HTTP. En v1 no hay WebSocket.
- **Why:** El mapa solo escucha; SSE reconecta solo, atraviesa proxies y no necesita biblioteca de canal bidireccional.
- Cumple AD-4: el flujo empuja la proyección, nunca la historia.

### AD-10 — La geometría se calcula en el backend, no en la base

- **Binds:** E05, E08
- **Prevents:** dos implementaciones de «distancia al corredor» —una en SQL y otra en código— que discrepen sobre el mismo punto.
- **Rule:** La ruta planeada y las geocercas se guardan como coordenadas. El cálculo de distancia a polilínea, radio y cruce de geocerca vive en un solo módulo compartido por el ingestor y los reportes. No se agrega PostGIS.
- **Why:** 24 000 puntos al día no necesitan índice espacial, y AD-1 multiplica por instalación cada pieza que hay que operar.
- Si aparece una consulta espacial masiva que el módulo no pueda sostener, se revisa como decisión nueva; no se resuelve agregando la extensión a escondidas.

### AD-11 — API e ingesta en procesos separados

- **Binds:** all
- **Prevents:** que un reporte mensual pesado retrase la ingesta de telemetría y que reiniciar el ingestor corte las sesiones del tablero.
- **Rule:** La instalación corre dos contenedores desde la misma imagen: `api` y `worker`. El cursor del barrido y el estado de los trabajos viven en la base. No hay estado compartido en memoria.
- **Why:** Aislamiento de fallos sin pagar un orquestador.
- **Nota de proceso (E04, 2026-12-15):** `apps/api` sigue siendo el único proceso con el cliente OSRM; el `worker` dispara el recálculo de combustible por `POST /api/v1/internal/fuel/reconcile` con `X-Internal-Token`, sin estado en memoria y sin cambiar la costura interna `start-by-unit` de E02 (`AD-49`).
- **Nota de proceso (E04, 2026-12-16):** la reconciliación es single-flight con un advisory lock de sesión de PostgreSQL del servidor (`apps/api`) y presupuestos acotados (`AD-56`): lote interno de 6 s y captura/corrección de 2 s; lo que no alcanza queda en `fuel_segment_recalc_requests` para el siguiente ciclo del worker. El estado sigue en base, sin memoria compartida, y el contrato interno de E04 no cambia.
- **Nota de proceso (E03, 2026-12-25):** `E03` no agrega trabajos de worker; la despublicación de la hoja al cerrar/cancelar se evalúa al leer y las particiones y el congelamiento del veredicto siguen en `E05`.

### AD-12 — La captura del pin no admite excepciones de cobertura

- **Binds:** E01
- **Prevents:** que un pin fuera del extracto se guarde con un tiempo estimado inventado o vacío, y que la falta de cobertura se lea como una falla del sistema.
- **Rule:** La captura del pin produce uno de tres resultados y los nombra: ruta disponible, fuera de cobertura, ruteo no disponible. Solo el primero persiste el punto y su tiempo estimado. Los otros dos bloquean la captura con un mensaje explícito y distinto; no hay ruta de excepción, ni tiempo estimado nulo, ni guardado parcial (INV-12).
- **Why:** Decisión del dueño (2026-12-06): advertir siempre y no permitir excepciones.
- El resultado «ruteo no disponible» se registra como incidente operativo, porque es una falla y no una regla de negocio; el de «fuera de cobertura» no es un incidente, es la frontera del servicio.

### AD-13 — El extracto de OSRM se corta por instalación y se reconstruye por calendario

- **Binds:** E01, E02, E05
- **Prevents:** que una instalación cargue un mapa que no le toca, que la reconstrucción ocurra en horario de despacho o sin forma de volver atrás, y que un extracto recompilado **con otro algoritmo** borre el servicio de optimización del que depende el despacho.
- **Rule:** Cada instalación corta su propio extracto con un radio de 200 km alrededor de su centro de distribución —el doble del radio operativo— y lo reconstruye el primer domingo de cada mes a las 03:00 local, más a demanda cuando se abre un centro nuevo o cambia una vía de la que depende la operación. Reconstruir es administración fuera de línea: un script de `infra/`, no una tarea de la aplicación. El extracto se compila siempre con MLD —`osrm-extract`, luego `osrm-partition` y `osrm-customize`— y se sirve con `osrm-routed --algorithm mld`; no se usa `osrm-contract` ni CH.
- **Why:** El corte mensual cuesta minutos y ~1 GB de pico, y el doble de radio mantiene los destinos servidos lejos del borde, donde las vías quedan cortadas y una ruta puede salir corta y falsa (D-10).
- Cambio: se construye en un directorio nuevo, se valida con ~20 rutas fijas del centro a los poblados que atiende la operación comparadas contra el extracto vigente, y solo entonces se reapunta el volumen y se reinicia el contenedor. El directorio anterior se conserva para volver en un comando. Antes de reapuntar se comprueba además que `/trip` responde con una secuencia de tres paradas: con un extracto CH devuelve error y el despacho perdería el orden propuesto.
- La cobertura se define por respuesta y no por distancia: «fuera de cobertura» (AD-12) es que OSRM no devuelve ruta. Un reinicio dentro de la ventana de madrugada cae en «ruteo no disponible», que sí es un incidente.
- **Nota de proceso (E04, 2026-12-15):** el cálculo de tramos y huecos con OSRM vive en `apps/api` (`AD-49`); el worker no recibe `OSRM_BASE_URL` y solo programa el recálculo llamando a `POST /api/v1/internal/fuel/reconcile` con `X-Internal-Token`, sin estado en memoria y sin cambiar la costura `start-by-unit` de E02.
- **Nota de proceso (E04, 2026-12-16):** la caché de huecos `fuel_gap_estimates` se versiona por extracto/perfil con `OSRM_ROUTING_VERSION` (`AD-57`), que la administración offline del extracto actualiza al reconstruir o cambiar el perfil; `ruteo_no_disponible` reintenta 15/30/60 hasta cuatro fallos y pasa a dead-letter terminal sin bloquear el congelamiento.

### AD-14 — Sesión opaca en PostgreSQL y cuatro roles web separados

- **Binds:** all
- **Prevents:** tokens en `localStorage` sin revocación inmediata, mezcla de permisos entre mostrador, despacho, auditoría y administración de cuentas, y bloqueo del despliegue al desactivar al único administrador.
- **Rule:** La web usa sesión opaca persistida en PostgreSQL con cookie `HttpOnly`, `SameSite=Lax` y `Secure` bajo TLS, expiración de 12 horas por inactividad (*sliding*) y tope de 7 días. Toda sesión activa se revoca al instante cuando el usuario pasa a `inactivo`, cambia de rol o recibe reseteo de contraseña. Cada cuenta individual usa `username` único y hash `scrypt` (o `argon2id`), con un solo rol web fijo validado por capacidad en el backend: `vendedor` (exclusivo captura, corrección y cancelación de pedidos en E01), `supervisor` (despacho E02, mostrador sin teléfono E03, combustible E04, mapa vivo y cierre manual E05, dispositivos E07, análisis E08 en solo lectura), `dueño` (solo lectura operativa y auditoría en E04 (`Combustible`), E05, E06 y E08) y `administrador` (alta/baja de usuarios, rol, reseteo temporal con cambio obligatorio al siguiente ingreso y datos de empresa AD-1, sin permisos operativos ni de auditoría y sin poder desactivar al último `administrador` activo). El primer `administrador` se siembra por script CLI en `infra/`. El guard web de `/analisis` acepta a `supervisor` y `dueño` en solo lectura; `vendedor` y `administrador` no ven la entrada y una URL directa los redirige a su inicio de rol. En `E06` (`/analisis/comparacion-historica`), el `dueño` consulta la comparación histórica, registra y publica decisiones de gerencia (también exporta CSV e imprime con auditoría); el `supervisor` permanece en solo lectura (puede exportar CSV e imprimir con auditoría); `vendedor` y `administrador` siguen fuera de `/analisis` y de `/api/v1/analysis/*`. En `E03`, el `supervisor` empareja y revoca teléfonos, captura en mostrador y corrige tripulación de viaje cerrado; `supervisor` y `dueño` consultan la evidencia de entrega en solo lectura; `vendedor` y `administrador` quedan fuera de `/entregas*` y de su API; el operador en `apps/mobile` sigue sin sesión web.
- **Why:** Cierra OQ-13 / A-4 (D-11): con un monolito `api` y PostgreSQL ya presentes (AD-3, AD-7, AD-11), la sesión en base da revocación instantánea y compatibilidad nativa con SSE (AD-9) sin caché distribuida; además desacopla la gestión de cuentas de la auditoría del dueño y preserva la trazabilidad por persona en mostrador.
- El operador en `apps/mobile` mantiene autenticación por dispositivo sin cuenta (AD-5).
- **Nota (E03, 2026-12-25):** `E03` quedó en `done` con guard web de `/entregas*` (`supervisor` y `dueño` en lectura de evidencia, `supervisor` en mostrador/teléfonos/corrección; `vendedor` y `administrador` fuera) y la extensión aditiva de tripulación incorporada al contrato de E02 v1.1.0 (`AD-90`). No se agrega un quinto rol ni sesión de operador.
- **Nota (E06, 2026-12-27):** `AD-14` se amplía sin agregar roles ni sesión: en `/analisis/comparacion-historica` el `dueño` escribe decisiones de gerencia (borrador, publicación inmutable y corrección por decisión nueva que cita la anterior) y exporta/imprime con auditoría; el `supervisor` lee la misma vista, exporta CSV e imprime con auditoría pero no escribe decisiones (`403 DECISION_WRITE_FORBIDDEN`); `vendedor` y `administrador` quedan rechazados en la vista y en `/api/v1/analysis/*` (`403 FORBIDDEN`), incluido el informe mensual, los no comparables, la vista trimestral y las exportaciones (`AD-96`, `AD-101`, `AD-104`).

## Consistency conventions

| Concern | Convention |
|---|---|
| Idioma del dominio | Español para sustantivos y estados; inglés para código, tablas y columnas |
| Identificadores de negocio | UUIDv7, generados donde nace el hecho —también en el teléfono sin conexión— para que el reintento no duplique |
| Identificadores de telemetría | Llave de contenido: hash de IMEI, hora de fix y coordenadas; nunca el `positionId` de Traccar |
| Tiempo | Todo instante en UTC con zona; la hora de origen del punto manda y no se reescribe |
| Unidades | Velocidad en km/h dentro del sistema (Traccar entrega nudos y se convierte al ingerir); distancia en metros; combustible en litros con dos decimales |
| Dinero | Decimal exacto, nunca coma flotante |
| Mutación | Telemetría, firma y eventos de entrega son append-only; nada se edita ni se borra (INV-16, INV-17) |
| Fechas retroactivas | Rechazadas en cargas y cierres (INV-18) |
| Errores de API | Un sobre único con código, mensaje y campos inválidos; nunca trazas al cliente |
| Configuración | Variables de entorno; ningún secreto en el repositorio |

## Stack

| Name | Version | Nota |
|---|---|---|
| Node.js | 26 LTS (26.x) | LTS desde octubre de 2026, soporte hasta 2029. Node 24 LTS es la salida si una dependencia se atrasa |
| PostgreSQL | 18.x | Elegido sobre 19 (publicado el 19 de noviembre de 2026) por madurez de tres semanas; se sube a 19 cuando haya un par de versiones menores |
| Docker Compose | v2 | AD-7 |
| Traccar | 6.x estable al desplegar | Se fija la versión en la instalación y se actualiza a mano (D-4) |
| OSRM | última estable al desplegar | Extracto propio de cada instalación, 200 km a la redonda; reconstrucción mensual (AD-13) |
| React | 19.x | Web de ventas, despacho y monitoreo |
| React Native + Expo | RN 0.88.2 / Expo SDK 58 (`expo 58.1.5`) | Fijado por `AD-93` de E03; React 19.3.0; Android, APK interno/EAS o sideload controlado, sin OTA; versión mínima aplicada por el servidor |

La versión de React Native y Expo quedó fijada al abrir `E03` (`AD-93`): Expo SDK 58 con `expo 58.1.5`, React Native `0.88.2` y React `19.3.0`, verificados en npm registry el 2026-12-25.

## Structural seed and operations

**Servicios por instalación**

| Servicio | Función | Estado |
|---|---|---|
| `api` | HTTP, tiempo real, cálculo de ETA y alertas | stateless |
| `worker` | Ingesta de Traccar, barrido de reconciliación, trabajos de cierre y recálculo | stateless con cursor en base |
| `postgres` | Datos de negocio y telemetría particionada | con volumen |
| `osrm` | Ruteo; sin puertos públicos | stateless, reconstruible |
| `traccar` | Puente de protocolo con su búfer | con volumen corto (14 días) |
| `traccar-db` | Búfer de Traccar | con volumen corto |
| `proxy` | TLS y entrada única | stateless |

**Envolvente operativo.** ~24 000 puntos al día con 40 unidades, ~26 millones en tres años. Con un extracto de 200 km a la redonda, OSRM ocupa ~0,3 GB estimados en operación y ~1 GB en su pico de preprocesamiento: **el peso del host lo pone la telemetría retenida y el Postgres de negocio, no el ruteo**. La estimación suma 4–5,5 GB en operación, así que 8 GB alcanzan con margen y 16 GB dejan sitio para compartir el host; el número se mide en A-6. El host se dimensiona para 40 unidades y arranca con 10. Respaldo diario de `postgres` con verificación semanal de restauración; el búfer de Traccar no se respalda porque no es fuente de verdad. Cada instalación tiene su propio despliegue; antes de tocar la de un cliente se pasa por una instalación de ensayo.

**Si el host se comparte con otra aplicación** —es viable y no cambia nada del diseño—: cada servicio corre con límite de memoria y de CPU y política de reinicio, para que el vecino no pueda hacer que el kernel mate a Postgres; el proxy es el único que ve dos redes y el puerto del protocolo de Traccar es de Geokontrol; y el host sigue siendo un solo punto de falla con una sola ventana de mantenimiento, así que no se comparte con el ERP ni con nada de lo que dependa la facturación del cliente. La instalación de ensayo, en ese caso, va en otra máquina.

**Semilla de directorios** (monorepo, según `AGENTS.md`)

```text
apps/api        módulos de dominio y HTTP
apps/worker     ingesta, barrido y trabajos
apps/web        React
apps/mobile     React Native + Expo (E03)
packages/core   entidades, reglas y contratos compartidos
infra/          compose, migraciones y operación
```

**Entidades y relaciones**

```mermaid
erDiagram
  UNIDAD ||--o{ VIAJE : "abre"
  UNIDAD ||--o{ PUNTO_TELEMETRIA : "produce"
  UNIDAD ||--o| DISPOSITIVO : "lleva"
  VIAJE ||--o| RUTA_PLANEADA : "planea"
  VIAJE |o--o{ PARADA : "contiene"
  PARADA }o--o{ PEDIDO : "agrupa"
  PEDIDO }o--|| PUNTO_ENTREGA : "se entrega en"
  VIAJE ||--o| VEREDICTO : "se juzga con"
  UNIDAD ||--o{ TRAMO_CONSUMO : "consume"
  TRAMO_CONSUMO ||--o{ CARGA_COMBUSTIBLE : "cierra y abre"
  RUTA_PLANEADA ||--o{ GEOCERCA : "define el corredor"
  SITIO ||--o{ GEOCERCA : "se rodea de"
  UNIDAD ||--o{ ALERTA : "dispara"
  VIAJE ||--o{ EVENTO_ENTREGA : "registra"
```

Un viaje puede no tener paradas —un traslado, una carga de combustible— y siempre puede tener ruta planeada: el corredor es una geocerca de la ruta (INV-10) y el corralón es una geocerca del sitio, entendido como el centro de distribución o el patio donde duerme la unidad. Ninguna geocerca pertenece a la unidad; la unidad solo se evalúa contra ellas y dispara alertas.

## Contract index

| Contract | Status | Owning epic | Canonical path |
|---|---|---|---|
| Ingesta de telemetría (push + barrido, llave idempotente) | decided | E05 | se detalla en el diseño de E05 |
| Alta de dispositivos por lote | decided | E07 | [Diseño de E07](../tickets/epic-dispositivos/arch-epic-dispositivos/arch-epic-dispositivos.md) y [contract.yaml](../tickets/epic-dispositivos/arch-epic-dispositivos/contract.yaml) (`AD-70`, `AD-73`, `AD-80`, `AD-81`), sobre la [hoja de instalación](../E07-dispositivos/hoja-de-instalacion.md) |
| Captura y persistencia del pin (Google), con sus tres resultados: ruta disponible, fuera de cobertura y ruteo no disponible | decided | E01 | [Diseño de E01](../tickets/epic-pedido-con-pin-verificado/arch-epic-pedido-con-pin-verificado/arch-epic-pedido-con-pin-verificado.md#validación-osrm-y-parámetros-de-google-maps-e01-s2-e01-s3) y [contract.yaml](../tickets/epic-pedido-con-pin-verificado/arch-epic-pedido-con-pin-verificado/contract.yaml) (`AD-12`, `AD-19`) |
| Ruteo interno (OSRM, solo backend) | decided | E01, E02 | [Diseño de E01](../tickets/epic-pedido-con-pin-verificado/arch-epic-pedido-con-pin-verificado/arch-epic-pedido-con-pin-verificado.md#validación-osrm-y-parámetros-de-google-maps-e01-s2-e01-s3) y [contract.yaml](../tickets/epic-pedido-con-pin-verificado/arch-epic-pedido-con-pin-verificado/contract.yaml) (`AD-13`, `AD-17`); el cálculo multiparada y `/trip` en [Diseño de E02](../tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion.md#story-seam-contracts) y su [contract.yaml](../tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/contract.yaml) (`AD-22`) |
| Autenticación, sesiones y gestión de cuentas | decided | E01 | [Diseño de E01](../tickets/epic-pedido-con-pin-verificado/arch-epic-pedido-con-pin-verificado/arch-epic-pedido-con-pin-verificado.md#autenticación-cuentas-y-empresa-e01-s1) y [contract.yaml](../tickets/epic-pedido-con-pin-verificado/arch-epic-pedido-con-pin-verificado/contract.yaml) (`AD-14`, `D-11`) |
| Ruta planeada del viaje y corredor de geocercas | decided | E02, E08 | [Diseño de E02](../tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion.md#data-schema-and-migrations) y [contract.yaml](../tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/contract.yaml) (`AD-22`, `AD-23`; `AD-10`); la evaluación histórica del desvío reutiliza esa geometría y la histéresis de `E05` y vive en el [Diseño de E08](../tickets/epic-planeado-contra-real/arch-epic-planeado-contra-real/arch-epic-planeado-contra-real.md) (`AD-61`) |
| Ciclo de vida del viaje y arranque por telemetría | decided | E02, E05 | [Diseño de E02](../tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion.md#ciclo-de-vida-del-viaje) y [contract.yaml](../tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/contract.yaml) v1.2.0 (`AD-21`, `AD-26`, `AD-28`, extensión `AD-90` de E03). El arranque por telemetría es un contrato interno `apps/worker` → `apps/api` con `X-Internal-Token` (`INTERNAL_API_TOKEN`), idempotente. `E02` produce el viaje y su bitácora; `E05` cierra y congela el veredicto (`trip_verdicts.frozen_at`); `E03` lee esa cota y extiende `PATCH /api/v1/dispatch/trips/:id/crew` para `cerrado` mientras el veredicto no esté congelado (`TRIP_VERDICT_FROZEN` si lo está), con no-op `TRIP_CREW_NO_CHANGE` sin evento cuando no hay cambio real (`AD-90`, 2026-12-26). |
| Catálogos operativos y parámetros de despacho | decided | E02, E09 | [Diseño de E02](../tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion.md#data-schema-and-migrations) y [contract.yaml](../tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/contract.yaml) (`AD-25`): el esquema lo fija `E02` y `E09` lo administra sin cambiar las columnas que el despacho lee. `units` suma `fuel_reference_l100km NUMERIC(5,2) NULL` con rango `0.01..100.00` y auditoría `fuel_reference_updated_by/at` (migración `202612150001`; `NULL` = sin referencia), administrada por API propia de E04 para el `administrador` ([Diseño de E04](../tickets/epic-combustible/arch-epic-combustible/arch-epic-combustible.md), `AD-52`); E02/E09 conservan sin cambio las columnas que ya leen. |
| Veredicto de continuidad por viaje (completo, incompleto, excluido) | decided | E04, E05, E06 | se detalla en el diseño de E05 (AD-6); E04 lo lee sin recalcular (AD-48) en el [Diseño de E04](../tickets/epic-combustible/arch-epic-combustible/arch-epic-combustible.md) y su [contract.yaml](../tickets/epic-combustible/arch-epic-combustible/contract.yaml); E03 lee `trip_verdicts.frozen_at` como cota para mostrador y corrección de tripulación sin escribirlo ni recalcularlo (`AD-90`); E08 lo muestra guardado y congela su resumen con `trip_verdicts.frozen_at` ([Diseño de E08](../tickets/epic-planeado-contra-real/arch-epic-planeado-contra-real/arch-epic-planeado-contra-real.md), `AD-59`, `AD-60`) |
| Cargas, tramos y atribución de combustible | decided | E04 | [Diseño de E04](../tickets/epic-combustible/arch-epic-combustible/arch-epic-combustible.md) y [contract.yaml](../tickets/epic-combustible/arch-epic-combustible/contract.yaml) (`AD-42`..`AD-58`): reconciliación single-flight con presupuesto (`AD-56`), caché OSRM versionada y dead-letter (`AD-57`), overview acotada y lecturas consistentes (`AD-58`); consumidores `E06` (informe mensual) y `E08` (ficha del viaje) leen sin recalcular. E08 copia la atribución con `completeness`/`incompleteReasons` y estado de cálculo (`AD-63`) y reutiliza `GET /api/v1/fuel/units` (`AD-55`, `AD-66`) |
| Resumen materializado planeado contra real y API de `análisis` | decided | E08 | [Diseño de E08](../tickets/epic-planeado-contra-real/arch-epic-planeado-contra-real/arch-epic-planeado-contra-real.md) y [contract.yaml](../tickets/epic-planeado-contra-real/arch-epic-planeado-contra-real/contract.yaml) (`AD-59`..`AD-69`; [ADR](../../../docs/decisions/adr-resumen-materializado-planeado-contra-real-y-congelamiento-por-componentes.md)): `analysis_trip_summaries` por viaje con estados `pendiente`/`en_calculo`/`listo`, congelamiento por componentes, API de ficha, lista y rango; `E06` lo lee y agrega periodos sin recalcular (`AD-96`..`AD-105`) |
| Comparación histórica mensual, informe cerrado y decisiones de gerencia | decided | E06 | [Diseño de E06](../tickets/epic-comparacion-historica/arch-epic-comparacion-historica/arch-epic-comparacion-historica.md) y [contract.yaml](../tickets/epic-comparacion-historica/arch-epic-comparacion-historica/contract.yaml) (`AD-96`..`AD-105`): periodo mensual calendario en `America/Mexico_City` por `operational_date`, cierre automático por trabajo `analysis-monthly` (locks `20261228`/`20261229`, backoff 15/30/60, presupuesto 8000 ms), informe inmutable `analysis_monthly_*` por periodo/unidad/flota con referencias y snapshots conservados, decisiones `analysis_manager_decisions` (borrador, publicación inmutable, corrección citada, medición antes/después y periodo siguiente), auditoría de decisiones y exportaciones/impresión; lee sin recalcular `analysis_trip_summaries` (E08), `fuel_segment_comparisons`/atribución (E04), `trip_verdicts` (E05) y `device_links`/`devices` (E07) y no llama a OSRM; migración propuesta `202612270001` (no aplicada) |
| Foto de comprobante de combustible | decided | E04 | [Diseño de E04](../tickets/epic-combustible/arch-epic-combustible/arch-epic-combustible.md) y [contract.yaml](../tickets/epic-combustible/arch-epic-combustible/contract.yaml) (`AD-51`): almacenada en PostgreSQL (`fuel_load_photos`) y servida por la API autenticada en `GET /api/v1/fuel/loads/:id/photo` |
| Rendimiento de referencia por unidad | decided | E04 | [Diseño de E04](../tickets/epic-combustible/arch-epic-combustible/arch-epic-combustible.md) y [contract.yaml](../tickets/epic-combustible/arch-epic-combustible/contract.yaml) (`AD-52`): `units.fuel_reference_l100km` administrada por API propia de E04 para el `administrador` |
| Folio del ERP como clave externa (no única, corrección y cancelación) | decided | E01, E02 | [Diseño de E01](../tickets/epic-pedido-con-pin-verificado/arch-epic-pedido-con-pin-verificado/arch-epic-pedido-con-pin-verificado.md#pedidos-entrega-conjunta-y-avisos-de-tablero-e01-s2e01-s4) y [contract.yaml](../tickets/epic-pedido-con-pin-verificado/arch-epic-pedido-con-pin-verificado/contract.yaml) (`OQ-3`, `AD-16`; tablero en E02, `AD-26`) |
| Sincronización móvil, credencial de dispositivo, emparejamiento y cola offline | decided | E03 | [Diseño de E03](../tickets/epic-entrega-firmada/arch-epic-entrega-firmada/arch-epic-entrega-firmada.md) y [contract.yaml](../tickets/epic-entrega-firmada/arch-epic-entrega-firmada/contract.yaml) v1.3.0 (`AD-83`..`AD-86`, `AD-93`): un teléfono activo por viaje, descarte hasta `quantity` más descarte explícito por elemento para errores permanentes, inventario reportado, entrega en canje/route-sheet/sync, acuse por elemento y reemplazo UUIDv7 auditado sin descarte silencioso, reloj corregido con auditoría y versión mínima por entorno. `E03` en `done` (2026-12-25, retrospectiva `accepted-with-open-items`); el stack móvil queda fijado por `AD-93` y las migraciones `202612260001`..`202612260007` aplicadas (40 en total hasta `202612260007`) |
| Evento de entrega append-only, firma/foto y evidencia web | decided | E03, E08 | [Diseño de E03](../tickets/epic-entrega-firmada/arch-epic-entrega-firmada/arch-epic-entrega-firmada.md) y [contract.yaml](../tickets/epic-entrega-firmada/arch-epic-entrega-firmada/contract.yaml) v1.3.0 (`AD-87`, `AD-88`, `AD-91`, `AD-92`, `AD-94`, `AD-95`); `occurredAt` corregido y `delivery_event_analysis_v` disponible desde `E03` (done 2026-12-25). `E08` la consumirá como `AnalysisDeliveryEvent` opcional en la ruta positiva de `E08-REQ-26`, que sigue en `_bmad-output/backlog/story-adoptar-evidencia-de-e03-en-e08.md`; `builder.ts` mantiene `deliveryEvent=null` y el contrato de `E08` no cambia en esta pasada |
| Cierre automático seguro y resolución de pedidos abiertos de viajes cerrados | decided | E02, E05 | [ADR](../../../docs/decisions/adr-cierre-automatico-seguro-y-resolucion-de-pedidos-abiertos.md) y plan `plan-cierre-automatico-seguro-y-liberacion-pedidos.md`: cierre automático solo con paradas con arribo y pedidos no cancelados con evento (A1, `cierre_sugerido` si falta); cierre manual bloquea `cancelacion_solicitada` con `409 TRIP_HAS_PENDING_CANCELLATIONS`; `POST /api/v1/dispatch/trips/:id/resolve-open-orders` (B1, `TripDetail.resolvableOrders`, dos destinos, liberación marcada con migración `202612300001`, eventos `open_orders_resolved`/`released_from_closed_trip`); guarda del vendedor `409 ORDER_CANCELLATION_TRIP_NOT_OPEN`; carreras serializadas viaje→pedidos; diagnóstico read-only en `infra/diagnostics/cancelacion_solicitada_viaje_cerrado.sql` |
| Señal de cierre sugerido y corrección de tripulación de viaje cerrado | decided | E03, E02, E05 | [Diseño de E03](../tickets/epic-entrega-firmada/arch-epic-entrega-firmada/arch-epic-entrega-firmada.md) y [contract.yaml](../tickets/epic-entrega-firmada/arch-epic-entrega-firmada/contract.yaml) v1.3.0 (`AD-89`, `AD-90`); `PATCH /api/v1/dispatch/trips/:id/crew` aditivo ya reflejado en el [contrato de E02](../tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/contract.yaml) v1.2.0 y su [diseño](../tickets/epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion/arch-epic-agrupacion-y-asignacion.md): `cerrado` solo con veredicto no congelado, `reason?` opcional en `dispatch_events:crew_corrected`, `TRIP_VERDICT_FROZEN`, sin `TRIP_OPERATOR_BUSY` en `cerrado`, `TRIP_UNIT_IMMUTABLE`, `cancelado` con `TRIP_NOT_EDITABLE_IN_STATUS`, `409 TRIP_CREW_NO_CHANGE` sin evento cuando no hay cambio real tras normalizar (el motivo distinto con tripulación idéntica es no-op; precedencia forma → 404 → unidad → estado → no-op → activos/ocupación), evidencia de entrega intacta, operador leído de la tripulación vigente y migración `202612260004` (E03) que vuelve `dispatch_events` append-only. Alerta `cierre_sugerido` con la compuerta completa de `E05` (viaje `en_curso` con `started_at` no nulo, salida vía `hasCorralonExit`, prueba preferida anclada al viaje antes de la compuerta; `started_at` nulo o sin salida → `sin_prueba_corralon`), sin tercer camino de cierre, y hoja publicada en solo lectura al cerrar/cancelar sin revocar credencial (`E03-OQ-5`). Decisión del dueño 2026-12-26 aplicada; sin pendientes de esas costuras |
| Estado del dispositivo y línea diaria | decided | E07 | [Diseño de E07](../tickets/epic-dispositivos/arch-epic-dispositivos/arch-epic-dispositivos.md) y [contract.yaml](../tickets/epic-dispositivos/arch-epic-dispositivos/contract.yaml) (`AD-70`..`AD-78`, `AD-80`, `AD-81`), sobre la [hoja de instalación](../E07-dispositivos/hoja-de-instalacion.md) |
| Fixture de traza real de la puerta Fase 1 | decided | E07, E08 | [Diseño de E07](../tickets/epic-dispositivos/arch-epic-dispositivos/arch-epic-dispositivos.md) y [contract.yaml](../tickets/epic-dispositivos/arch-epic-dispositivos/contract.yaml) (`AD-79`, `DeviceFixtureV1` v1); consumidor [Diseño de E08](../tickets/epic-planeado-contra-real/arch-epic-planeado-contra-real/arch-epic-planeado-contra-real.md) (`E08-S1`, `E08`) |
| Registro automático de dispositivos en Traccar | decided | E07 | [Diseño de E07](../tickets/epic-dispositivos/arch-epic-dispositivos/arch-epic-dispositivos.md), [contract.yaml](../tickets/epic-dispositivos/arch-epic-dispositivos/contract.yaml) v1.1.0 (`AD-81`), [ADR](../../../docs/decisions/adr-registro-automatico-de-localizadores-en-traccar.md) y migración `202612240001_dispositivos_traccar_sync.sql`; job `devices-traccar-sync` por `uniqueId`=IMEI sobre la API interna de Traccar (E05/E08 sin cambios) |

## Capability map

| Epic | Capacidad | Módulo | Decisiones que la gobiernan |
|---|---|---|---|
| E01 | Pedido con pin verificado | `comercial` | AD-7, AD-12, AD-13, AD-14; INV-12 |
| E02 | Agrupación y asignación | `despacho` | AD-2, AD-5, AD-13; INV-19 |
| E03 | Entrega firmada | `despacho` + `apps/mobile` | AD-5, AD-8; INV-8, INV-14, INV-16 |
| E04 | Combustible | `combustible` | AD-2, AD-6; INV-7 |
| E05 | Seguimiento en vivo | `telemetría` | AD-2, AD-4, AD-6, AD-8, AD-9, AD-10, AD-13; INV-1 a INV-6 |
| E06 | Comparación histórica | `análisis` | AD-6, AD-67, AD-96..AD-105; INV-7, INV-9, INV-15 |
| E07 | Dispositivos | `dispositivos` | AD-2, AD-8, AD-41, AD-70..AD-81; D-1 a D-9, D-11 |
| E08 | Planeado contra real | `análisis` + `telemetría` | AD-2, AD-6, AD-10, AD-59..AD-69; INV-10 |

AD-1, AD-3, AD-7 y AD-11 atan todas las épicas; la columna solo repite las que además son propias de esa capacidad.

## Explicitly deferred decisions

| Decisión | Quién la toma | Cuándo |
|---|---|---|
| Columnas, índices y payloads exactos de cada contrato | Diseño de épica | Al abrir cada épica |
| Módulo y repositorio de los catálogos operativos | Diseño de E09, sobre el esquema que fija `AD-25` | Al abrir E09 |
| Medición del tamaño del VPS: la estimación es 4–5,5 GB en operación y 8 GB bastan, pero falta medirlo con el extracto real y con 40 unidades reportando | Arquitecto | Antes de E05 (A-6) |
| Umbrales de OQ-10 (plazo de reconciliación) y OQ-12 (horario del corralón) | Dueño | Antes de E05 |
| Umbral del veredicto de continuidad (OQ-14) | Dueño y arquitecto | Antes de E05 |
| Retención exacta de telemetría | Dueño y arquitecto | Antes de E05 (OQ-15) |
| Captura de una traza real completa en la puerta Fase 1 de E07 (puntos del localizador, eventos de geocerca y versión de ruta vigente) como fixture de aceptación | Operación / E07 | Antes de cerrar `E08-S1` y `E08` |
| ~~Versión de React Native y Expo~~ | Diseño de E03 | **Resuelta** el 2026-12-25 por `AD-93`: Expo SDK 58 (`expo 58.1.5`), React Native `0.88.2`, React `19.3.0`; APK interno/sideload sin OTA |

Las preguntas abiertas del negocio (OQ-1 a OQ-15) viven en el [PRD](../prd-geokontrol/prd-geokontrol.md#deferred-decisions-and-risks) y no se repiten aquí; esta tabla solo registra lo que la arquitectura difiere.

**Pendientes en backlog (no resueltos en esta sincronización):**

- `_bmad-output/backlog/story-decisiones-de-costura-e03-e05-e02.md`: decisión del dueño 2026-12-26 aplicada en arquitectura/contrato (`AD-89`/`AD-90`, E03 v1.3.0, E02 v1.2.0); queda para `bmad-build` alinear `close-signals.ts`, `trips.ts` y pruebas.
- `_bmad-output/backlog/story-salida-contractual-para-errores-permanentes-de-cola.md`: contrato, DTOs/errores y migración `202612260007` listos; queda para `bmad-build` implementar API, móvil, web y pruebas.
- `_bmad-output/backlog/story-adoptar-evidencia-de-e03-en-e08.md`: adoptar `delivery_event_analysis_v`/`DeliveryEventForAnalysis` en `E08-REQ-26` sin tocar `builder.ts` ni la compuerta FMC130/E08.
- `_bmad-output/backlog/story-humo-android-real-y-montaje-movil-de-e03.md`, `story-endurecer-mostrador-y-elegibles-de-e03.md`, `story-reconciliar-ux-y-prd-de-e03.md` y `story-deuda-menor-de-e03-refactor-y-s2.md`: deuda abierta de `E03`.
- `_bmad-output/backlog/story-deuda-abierta-de-e02-documentacion-pruebas-y-refactor.md`: pendientes de la retrospectiva de `E02` (UX de `EXPERIENCE.md`, suite de integración por historia, aviso ruidoso sin PostgreSQL, decisión de `E05` sobre `INV-3`, mockups en `context` y refactor de `trips.ts`/`DispatchPage.tsx`).

