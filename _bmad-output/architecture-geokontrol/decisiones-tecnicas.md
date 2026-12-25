---
title: "Geokontrol — Registro de decisiones técnicas"
label: "Decision log"
status: final
created: "2026-12-05"
updated: "2026-12-25"
sources:
  - "Documento de Lineamientos Arquitectónicos.docx / logistica.pdf (lineamientos técnicos del cliente)"
  - "AGENTS.md (stack y restricciones no obvias del repo)"
  - "Conversación de facilitación del PRD de la iniciativa (elección de hardware)"
  - "_bmad-output/initiative-geokontrol/prd-geokontrol/prd-geokontrol.md (OQ-9, E05, E07)"
  - "Validación de la cadena de hardware en bmad-party-mode, 2026-12-05 (Winston, Amelia, Mary y el dueño)"
  - "Decisión del dueño (2026-12-25): admitir Teltonika FMC003-MCIB0 como segundo modelo soportado para vehículos candidatos"
---

# Geokontrol — Registro de decisiones técnicas

Este documento guarda **qué se decidió ya** sobre la tecnología, para que no dependa de la memoria de una conversación. No es la arquitectura: no describe esquemas de datos, endpoints ni despliegues. Cuando una decisión fija un contrato al nivel que impide que dos constructores diverjan —D-5 y D-6—, aquí queda el límite, no su implementación. Ese documento ya existe: es la [espina de arquitectura](../initiative-geokontrol/arch-spine-geokontrol/arch-spine-geokontrol.md), escrita con este registro como entrada.

Lo leen el arquitecto, Sofía (product owner) y quien construya E05 y E07.

**Cómo leerlo**

- **D** — decidido. Se puede construir encima.
- **P** — propuesto, sin validar. Se puede planear, no cerrar.
- **A** — abierto. Nadie lo ha decidido y alguien tiene que hacerlo.

## Lo que viene del brief

El documento de lineamientos ya fijó el stack. No se rediscute aquí; se cita para que la arquitectura no lo contradiga.

| Pieza | Para qué | Estado |
|---|---|---|
| React web | Ventas, despacho y monitoreo en vivo | D (brief) |
| React Native | App del operador: hoja de ruta, evidencia, cola offline | D (brief) |
| Node.js | API REST, tiempo real, ingesta de telemetría, cálculo de ETA y alertas | D (brief) |
| OSRM autoalojado en Docker sobre VPS Ubuntu | Ruteo, distancia y tiempo estimado | D (brief) |
| Google Maps Platform | Mapa, captura del pin y geocercas visuales | D (brief) |
| Base relacional | Pedidos, viajes, paradas, unidades, combustible | D (brief), motor A |
| Almacén de telemetría | Puntos de posición y su historia | D (brief), tecnología A |

## Lo que decidiste en la conversación

| ID | Decisión | Consecuencia |
|---|---|---|
| D-1 | Localizador **Teltonika FMC130 o FMC003-MCIB0** (ambos con variante de bandas americanas MCIB0 obligatoria). FMC130 fijo en la unidad con alimentación permanente 12/24 V, masa y señal de ignición; FMC003 en puerto OBD-II, sin cableado 12/24 V, masa ni DIN de ignición | Aporta posición, ignición y energía sin depender del operador. Es la fuente que sostiene la vigilancia del vehículo (CAP-5) y la presencia en corralón (KR-3.2). FMC130: sin antena externa y con IP41, dentro de cabina, nunca en caja de carga ni en bajos; evidencia `montaje` + `fusible`. FMC003: conexión OBD-II asegurada, evidencia `montaje` + `conexion_obd`, ignición por voltaje (umbrales 12/24 V) o RPM por OBD con advertencia de puerto OBD-II no conmutado y riesgo de desconexión; sin entradas/salidas, 1-Wire, impulsos ni adaptador CAN; datos OBD de odómetro/combustible fuera de alcance |
| D-2 | **Traccar** como puente de protocolo **con búfer corto**: traduce el binario del localizador y guarda posiciones hasta 14 días como respaldo de entrega | No es fuente de verdad y su esquema no entra al modelo de Geokontrol, pero **sí almacena**. Sin ese búfer la entrega pierde puntos (ver D-6). Su retención es un horizonte de recuperación, no un archivo |
| D-3 | **Normalizador en el backend Node.js** | Es el único componente que escribe telemetría, y el que borra la diferencia entre las tres modalidades de rastreo. También resuelve IMEI→unidad, convierte unidades —Traccar entrega velocidad en nudos—, marca validez y aplica la deduplicación de fuentes. Ningún cliente web ni móvil habla con el localizador, con Traccar ni con el ruteo |
| D-4 | Traccar **autoalojado en contenedor propio**, con su propio Postgres y retención de 14 días, en el mismo VPS que OSRM pero sin compartir contenedor ni red con él | Los equipos entran por TCP al puerto del protocolo; OSRM sigue sin puertos públicos (INV-11). Costo de operación: +1 GB de RAM, ~2–4 h/mes de parcheo y vigilancia, y una versión de Traccar fijada a mano |
| D-5 | Ingesta **push JSON autenticado desde Traccar + barrido de reconciliación cada 5 min** contra la API de Traccar, con inserción idempotente | El push da latencia; el barrido da completitud. Cada punto se identifica por un hash de (IMEI, hora de fix, lat/lng a 6 decimales), nunca por el `positionId` de Traccar |
| D-6 | Si el puente deja de entregar: **reintento acotado, recuperación por barrido y alerta; nunca descarte silencioso** (cierra A-7) | La cola de reintento de Traccar es de 100 posiciones y descarta al agotarse: el reintento por sí solo no garantiza nada. Los puntos solo se rechazan si no resuelven a una unidad conocida, y van a cuarentena, no a la basura |
| D-7 | SIM IoT de datos, **100 MB/mes por unidad**, sin plazo forzoso, con 4G Cat 1 y respaldo 2G. Reporte cada 60 s en movimiento, 300 s detenido y por evento de ignición | ~600 puntos por unidad al día y un consumo real de un dígito de MB al mes: el plan deja holgura para reenvíos y configuración remota. Cierra A-5 en el monto, no en el precio firmado |
| D-8 | El aviso al supervisor sale **solo por el tablero** (cierra OQ-7): sin SMS, correo ni push externo | No se integra ningún proveedor de mensajería. El riesgo asumido está escrito: un aviso que solo vive en pantalla no interrumpe a nadie, y se compensa con la línea diaria de equipos sin reporte y con el aviso de E05 al arrancar. Otro canal sería decisión nueva, no configuración |
| D-9 | **Una instalación por empresa**: cada distribuidora vive en su propio VPS, con su base, su OSRM y su Traccar (cierra A-9) | No hay multiempresa en la base ni columna de empresa en las tablas: el aislamiento es físico y INV-15 se cumple por construcción. El despliegue se vuelve un artefacto repetible y cada cliente se actualiza por separado; ningún reporte cruza empresas |
| D-10 | **Extracto de OSRM por instalación**: corte de 200 km alrededor del centro de distribución, reconstrucción mensual (primer domingo, 03:00) más a demanda, validación con ~20 rutas fijas y cambio por reapunte de directorio con reinicio de segundos (cierra A-8) | El doble del radio operativo mantiene los destinos servidos lejos del borde del corte, donde una vía cortada puede producir una ruta corta y falsa. La cobertura se define por la respuesta de ruteo, no por la distancia: «fuera de cobertura» es que OSRM no devuelva ruta. El reinicio vive en la madrugada; si cae en horario de operación se reporta como «ruteo no disponible» y es un incidente. Reconstruir es administración fuera de línea, no una tarea de la aplicación |
| D-11 | **Sesión opaca en PostgreSQL y cuatro roles web separados** (cierra A-4 / OQ-13): cookie `HttpOnly` (`SameSite=Lax`, `Secure` bajo TLS), 12 h de inactividad (*sliding*) con tope de 7 días, revocación inmediata al dar de baja, cambiar rol o restablecer contraseña; credenciales con `username` único y hash `scrypt` (o `argon2id`); primer `administrador` sembrado por CLI en `infra/`; reseteo temporal con cambio obligatorio al siguiente ingreso (`must_change_password`). Cuatro roles web fijos y excluyentes: `vendedor` (exclusivo mostrador E01), `supervisor` (despacho E02, mostrador sin teléfono E03, combustible E04, mapa vivo y cierre manual E05, dispositivos E07), `dueño` (solo lectura operativa y auditoría E05/E06/E08) y `administrador` (alta/baja de usuarios, asignación de rol, reseteo temporal y datos de empresa AD-1, sin permisos operativos ni de auditoría y protegido contra desactivar al último `administrador`). Operador móvil sigue por dispositivo (AD-5) | Da revocación instantánea y compatibilidad nativa con SSE (D-8 / AD-9) sin caché distribuida ni tokens en `localStorage`; desacopla la administración de cuentas de la auditoría del dueño y blinda la trazabilidad de `autor_id` en mostrador y despacho |

**D-1 a D-8** son la cadena de hardware validada antes de E07 (OQ-9, cerrada el 2026-12-05): las tres primeras vienen de la conversación de facilitación del PRD y las cinco siguientes de la validación. **D-9 y D-10** son del 2026-12-06 y salen de la arquitectura: una instalación por empresa y el extracto de OSRM. **D-11** cierra A-4 / OQ-13 el 2026-12-06 antes de abrir E01.

**Modo de despliegue de Traccar (D-4).** Contenedor propio, con su propio Postgres, junto a OSRM pero sin compartir nada con él:

- Los equipos entran por TCP al puerto del protocolo Teltonika. Es la única pieza, además de la API, que mira a internet; mantenerla aparte deja a OSRM sin puertos públicos, como ya exige INV-11.
- OSRM se reinicia cuando se reconstruye el extracto `.osm.pbf` (A-8). Traccar no puede caerse en esa ventana o los equipos pierden la sesión: vidas útiles distintas, contenedores distintos.
- Traccar guarda estado —sesiones, dispositivos, búfer— y OSRM es de solo lectura. Mezclarlos obliga a respaldar y versionar lo que no debe respaldarse.
- La prueba de que el contenedor está sano es la misma que usa E07: última conexión por IMEI.

**Por qué no el servicio del proveedor.** Con la flota en 20–40 unidades el dinero deja de ser empate: 1–3 USD por unidad al mes son 20–120 USD, contra 20–50 USD de VPS extra; en el extremo alto el autoalojado cuesta la mitad. Se descarta además porque agrega un segundo proveedor que no se puede probar, saca la evidencia de KR-3.2 de nuestra infraestructura y deja el contrato de reenvío en manos de quien puede cambiar de plataforma. Se pierde lo único que el proveedor sí da: un teléfono al que llamar cuando el puente no entrega. El arranque es por etapas —10, luego 10, y los últimos 20 según evaluación— así que el disparador de revisión no puede ser un número de unidades: con 10 el umbral sería inalcanzable. Se re-evalúa si a los tres meses de la fase uno no hay fecha para la fase dos, o si la operación pasa de 4 h/mes.

**Contrato de ingesta (D-5).** Dos caminos, una sola escritura:

- *Camino rápido:* Traccar reenvía cada posición decodificada por `POST` JSON a un endpoint interno del backend, con cabecera fija y alcanzable solo desde la red del contenedor. Se responde 2xx únicamente cuando el punto quedó escrito; si no, Traccar reintenta y el duplicado es inofensivo.
- *Camino de verdad:* cada 5 minutos el backend barre la API de Traccar por ventana de hora de fix, con 10 minutos de solape, desde el último punto ingerido de cada equipo. Es el barrido, no el push, lo que hace completa la entrega.
- *Idempotencia:* llave `sha256(IMEI | hora de fix UTC | lat 6 decimales | lng 6 decimales)`, índice único e inserción con `on conflict do nothing`. No se usa el `positionId`: es una secuencia local que cambia si se reconstruye la base de Traccar.
- *Sujeto del punto:* el punto se guarda con la **unidad** como sujeto y el IMEI como procedencia. Cambiar un localizador —o poner el repuesto— no puede partir la historia del camión en dos.
- *Frecuencia:* la fija el equipo, no el backend. Traccar entrega en el momento; el backend no consulta por reloj.
- *Deduplicación teléfono/localizador:* los dos puntos se guardan; nada se borra ni se actualiza (INV-17). La regla es de lectura: si un punto del localizador y uno del teléfono de la misma unidad caen a menos de 90 s y 50 m, el del localizador manda para presencia, geocerca y distancia; el del teléfono queda como corroboración y como evidencia del acto de entrega. El localizador no depende de la batería del operador; el teléfono sí, y por eso no puede ser la fuente de CAP-5.

**Cuando el puente deja de entregar (D-6, cierra A-7).** Tres fallas distintas, tres respuestas:

| Falla | Qué hace el sistema | Qué no hace |
|---|---|---|
| El equipo no tiene cobertura | Acumula en su memoria interna y reenvía al reconectar; el backend marca el hueco | No interpola ni inventa posición |
| Traccar no alcanza al backend | Reintenta y el barrido de 5 minutos recupera lo que se cayó | No se apoya en el reintento como garantía: su cola es acotada y descarta al agotarse |
| Traccar caído | El equipo no recibe acuse y sigue acumulando; al volver, el búfer recibe lo pendiente | No se re-registran equipos a mano: el alta real es de E07 y el backend descarta lo que no resuelve |

El horizonte de recuperación es el búfer: lo que exceda 14 días es pérdida declarada, no silenciosa. Y no se agrega una tercera alerta: E05 avisa al arrancar sin telemetría y E07 muestra la última conexión del dispositivo; A-7 no crea un temporizador de silencio paralelo.

**Aviso solo por tablero (D-8).** El aviso es una condición de la sesión abierta, no un mensaje que sale del sistema. Esto no es un detalle de interfaz: significa que no hay integración con proveedor de mensajería, ni número de teléfono que mantener, ni costo por mensaje, y que la entrega depende de que alguien tenga el tablero a la vista. El sistema no puede prometer puntualidad en el aviso; puede prometer que el estado está ahí y que el resumen diario lo enumera.

**D-1 confirmado, con dos correcciones.** El modelo no es "FMC130" a secas: es una familia con tres variantes de bandas. Se compra la americana (MCIB0: LTE B2/B4/B5/B7/B8/B28 y 2G B2/B3/B5/B8); pedir "FMC130" puede traer bandas europeas y el equipo no registra. Confirmar contra el operador elegido: MCIB0 no cubre B12/B17. Lo que se pierde al quedarse con este equipo: en carrocería metálica el GPS y la señal celular tienen menos margen que con antena externa, y la batería interna —de −20 a +40 °C— se degrada si la cabina se calienta al sol; solo sirve para manipulación, no para operar sin vehículo. Se acepta porque el radio es de 100 km y mayormente urbano, y se revisa si la prueba de campo muestra huecos de fix.

**D-1 ampliado (decisión del dueño, 2026-12-25).** Se admite **Teltonika FMC003-MCIB0** como segundo modelo soportado de localizadores para vehículos candidatos; `MCIB0` sigue siendo obligatorio para ambos modelos. La Fase 1 y la captura de la traza real de `E07-S4`/`E08-S1` se mantienen con FMC130 (una unidad FMC130 instalada y verificada más un viaje real cerrado completo); la cohorte operativa de Fase 1 sigue siendo solo FMC130 y FMC003 se habilita para vehículos candidatos después de la puerta Fase 1. El sistema acepta ambos modelos sin bloqueo duro por fase. Diferencias que la arquitectura y el contrato de `E07-S6` deben reflejar: (1) el alta captura, confirma y valida el modelo `FMC130` o `FMC003` por fila, rechaza el modelo desconocido y exige MCIB0 para ambos; (2) el modelo es visible en inventario y ficha para supervisor y dueño; (3) la evidencia fotográfica obligatoria es `montaje` + `fusible` en FMC130 y `montaje` + `conexion_obd` en FMC003, siempre dos fotos, con firma inmutable y correcciones posteriores como revisión o defecto; (4) FMC003 se conecta al puerto OBD-II con conector asegurado, sin cableado 12/24 V, masa ni DIN de ignición; (5) la ignición de FMC003 se configura por voltaje con umbrales según 12 V o 24 V, o por RPM mediante OBD, y la verificación advierte que el puerto OBD-II no es conmutado y que el conector puede desconectarse; (6) la verificación conserva los cinco pasos y su lógica para ambos modelos, con guía de causas probables propia del modelo, y bloquea la firma si voltaje o ignición no cumplen; no se agrega requisito ni lista de elegibilidad OBD-II como bloqueo de producto; (7) FMC003 no usa entradas/salidas, 1-Wire, impulsos ni adaptador CAN, y los datos OBD de odómetro y combustible quedan fuera de alcance; (8) `OQ-E07-3` se prueba en humo real con el primer FMC003 al recibirlo (`attributes.power` en voltios, `softwareVersion` e ignición configurada), sin bloquear construir con datos sembrados. El registro automático en Traccar de `E07-S5` aplica a ambos modelos; el nombre exacto del dispositivo en Traccar que incluya modelo lo define arquitectura (hoy `Localizador <IMEI>`). Esta ampliación no cambia la compuerta FMC130/E08 ni el alcance ya construido de `E07-S1`..`E07-S5`.

**D-2 corregido.** "Pieza de traducción" se queda corto: para no perder puntos, Traccar necesita guardar. Sigue sin ser fuente de verdad —su esquema no entra al modelo, su retención es de 14 días y se puede vaciar— pero es un búfer, y eso hay que operarlo y respaldar su configuración. El nombre correcto es "puente con búfer corto".

**D-3 confirmado y ampliado.** Además de ser el único escritor, el normalizador marca `valid=false` sin descartar: un punto sin fix es evidencia de bloqueo, no basura. El odómetro que el equipo pueda leer por CAN o impulso exige un adaptador que no está en esta decisión; si llega, se guarda como atributo y se usa de contraste de E04, no como fuente.

**Lo que esta validación no cierra:** A-6 (tamaño y operación del VPS, ahora con Traccar y su Postgres encima), A-2 (el búfer de Traccar no es el almacén de telemetría), el precio firmado de la SIM y la prueba de campo de la antena interna.

## Restricciones que ya son invariantes del PRD

No se repiten aquí como decisión técnica; se listan para que la arquitectura las trate como límites, no como sugerencias.

| Invariante | Qué obliga a la arquitectura |
|---|---|
| INV-10 | La ruta planeada y la trayectoria real se guardan separadas: dos modelos, no uno con columnas opcionales |
| INV-11 | Solo el backend consulta OSRM; la red interna no se expone a web ni móvil |
| INV-12 | El pin se persiste una vez: el geocoding ocurre al capturar, nunca en el despacho |
| INV-13 | ETA y alertas viven en el backend; el dispositivo no calcula demora |
| INV-14 | El cliente móvil encola puntos y eventos sin conexión y sincroniza al recuperarla |
| INV-15 | Toda consulta queda acotada a una empresa |
| INV-17 | Los puntos de telemetría son inmutables: sin `UPDATE` ni `DELETE` sobre ellos |
| INV-20 | Retención de telemetría de al menos tres años (plazo por confirmar, OQ-15) |

## Abierto

| ID | Decisión | Quién | Cuándo |
|---|---|---|---|
| A-6 | Tamaño medido del VPS y monitoreo del host (respaldo y operación ya decididos en la espina) | Arquitecto | Antes de E05 |

A-6 hereda una restricción de la validación: el VPS tiene que sostener OSRM, Traccar, el Postgres de Traccar y el almacén de telemetría en el mismo host. Para 20–40 unidades el peso **no** lo pone el grafo de OSRM: con un extracto de 200 km a la redonda, OSRM ocupa ~0,3 GB estimados en operación y ~1 GB en su pico de preprocesamiento. El peso lo pone la telemetría retenida —~24 000 puntos al día, ~26 millones en tres años, decenas de GB con índices— y el Postgres de negocio. La estimación suma 4–5,5 GB: 8 GB alcanzan con margen y 16 GB dejan sitio para compartir el host. El servidor se dimensiona para 40 y arranca con 10: el tamaño se calcula una vez, no por fase.

## Cerradas

| ID | Decisión | La cierra | Fecha |
|---|---|---|---|
| A-3 | Modo de despliegue de Traccar y contrato de ingesta hacia Node.js | D-4, D-5 | 2026-12-05 |
| A-5 | Plan de datos de la SIM, frecuencia de reporte y costo por unidad | D-7 (monto y frecuencia; el precio se firma con el proveedor) | 2026-12-05 |
| A-7 | Qué pasa cuando el puente deja de entregar: reintento, alerta o descarte | D-6 | 2026-12-05 |
| OQ-7 | Si el aviso al supervisor sale del tablero o también por otro canal | D-8 — solo tablero | 2026-12-05 |
| A-9 | Si la venta a otra distribuidora exige multiempresa desde el inicio o se aísla después | D-9 — una instalación por empresa | 2026-12-06 |
| A-1 | Motor de base relacional | AD-3 de la espina — PostgreSQL como único motor | 2026-12-06 |
| A-2 | Tecnología del almacén de telemetría y su política de retención | AD-3 de la espina — Postgres con particiones mensuales; el plazo exacto queda en OQ-15 | 2026-12-06 |
| A-8 | Periodicidad de reconstrucción del extracto `.osm.pbf` y radio cubierto | D-10 — corte de 200 km por instalación y calendario mensual | 2026-12-06 |
| A-4 | Modelo de autenticación, sesión y permisos por rol (OQ-13) | D-11 / AD-14 — sesión opaca en PostgreSQL + 4 roles web (`vendedor`, `supervisor`, `dueño`, `administrador`) | 2026-12-06 |

## Qué sigue

1. ~~La validación de la cadena de hardware en `bmad-party-mode` (OQ-9), que cierra A-3 y confirma o corrige D-1, D-2 y D-3.~~ Hecha el 2026-12-05: A-3, A-5 y A-7 quedan cerradas por D-4 a D-7.
2. ~~La arquitectura de la solución, que resuelve A-1 a A-9 y produce los contratos entre web, app, backend, OSRM y Traccar.~~ Hecha el 2026-12-06: A-1, A-2, A-4, A-8 y A-9 quedan cerradas por la espina y por D-9, D-10 y D-11; A-6 sigue abierta con dueño y época (antes de E05).

Este registro se actualiza cuando una de esas dos cosas cambie una decisión. No se actualiza para agregar detalle de implementación: eso vive en la arquitectura.
