---
title: "Runbook - Captura de la traza real de Fase 1 (E07) para desbloquear E08"
status: active
created: "2026-12-18"
updated: "2026-12-27"
sources:
  - "_bmad-output/initiative-geokontrol/E07-dispositivos/hoja-de-instalacion.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-dispositivos/prd-epic-dispositivos/prd-epic-dispositivos.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-dispositivos/arch-epic-dispositivos/contract.yaml"
  - "_bmad-output/initiative-geokontrol/tickets/epic-planeado-contra-real/epic-planeado-contra-real.md"
  - "docs/decisions/adr-fixture-de-traza-real-de-e07-para-e08.md"
  - "docs/decisions/adr-voltaje-y-firmware-de-localizador-por-extension-aditiva-de-e05.md"
  - "Decisión del dueño (2026-12-25): la captura del fixture se libera con una sola unidad FMC130 instalada y verificada y un viaje real cerrado"
  - "Decisión del dueño (2026-12-25): admitir Teltonika FMC003-MCIB0 como segundo modelo soportado para vehículos candidatos después de la puerta Fase 1"
---

# Runbook - Captura de la traza real de Fase 1

Esta captura es el paso humano (`hitl: true`) que desbloquea:

- `E07-S4` (7.4) y el cierre de la epica `E07` (Dispositivos);
- `E08-S1` (8.1) y el cierre de la epica `E08` (Planeado contra real).

Sin un viaje real cerrado con veredicto completo capturado desde la puerta Fase 1
no se cierra ninguna de las dos historias ni se ejecuta su retrospectiva. No se
fabrica un fixture real sintetico.

## 1. Resultado esperado

Un archivo descargado desde la puerta Fase 1, guardado **sin editar** en:

```
packages/analysis/test/fixtures/e07/traza-real-V<tripNumber>-v1.json
```

El archivo es `DeviceFixtureV1` (`schema = geokontrol.trace-fixture`, `schemaVersion = 1`)
con puntos del localizador, eventos de geocerca, ruta planeada vigente (`is_current = true`),
viaje con paradas y pedidos, y metadatos; sin sobres crudos de Traccar. Su nombre y
huella SHA-256 deben corresponder a la exportacion registrada en `device_fixture_exports`.

Criterio de traza completa: viaje **cerrado**, con **veredicto completo** (no
`incompleto`, `excluido` ni ausente), de una unidad con **localizador** (`source =
localizador` en los puntos), con paradas/eventos y ruta planeada vigente.

## 2. Prerrequisitos de despliegue

1. `main` desplegado por CI/CD (push a `main` o `workflow_dispatch`) y migraciones
   aplicadas hasta `202612240001_dispositivos_traccar_sync.sql`.
   Verificar `/health` y que los contenedores `api` y `worker` arrancaron despues de migrar.
2. Contenedores levantados: `postgres`, `osrm`, `traccar-db`, `traccar`,
   `traccar-cleanup`, `api`, `worker`, `proxy` (`docker compose -f infra/docker-compose.yml ps`).
   El script `infra/scripts/deploy.sh` los inicia todos.
3. `.env` del entorno con:
   - `APP_TIMEZONE=America/Mexico_City` (default del compose).
   - `INTERNAL_API_TOKEN` no vacio y compartido por `api`/`worker`; sin el, el push y
     el barrido de Traccar responden `401`.
   - `TRACCAR_BASE_URL=http://traccar:8082` y `TRACCAR_API_TOKEN` con el token de
     administracion de Traccar; con `TRACCAR_BASE_URL` vacio el worker no barre.
   - `TRACCAR_TELTONIKA_PORT` (default `5027`) alcanzable desde los equipos en campo
     (puerto TCP publicado en el host y abierto en firewall/NAT del VPS).
   - `TRACCAR_PANEL_PORT` (default `8082`) solo en loopback; para el panel usar
     tunel SSH (`ssh -L 8082:127.0.0.1:8082 usuario@vps`).
   - `TRACCAR_VERSION` fijada a la version verificada. Valor inicial del compose:
     `6.18.1`.
4. Panel de Traccar configurado:
   - crea un usuario administrador y su token (`TRACCAR_API_TOKEN`);
   - configura el reenvio (*forwarding*) de posiciones a
     `http://api:3000/api/v1/internal/telemetry/positions` con cabecera
     `X-Internal-Token: <INTERNAL_API_TOKEN>` (una posicion por peticion; Traccar
     reintenta ante 5xx);
   - no des de alta equipos manualmente en el panel de Traccar: el job
     `devices-traccar-sync` del worker registra automaticamente en el siguiente
     ciclo de 60 s cada localizador activo del alta por lote por su IMEI
     (`uniqueId`), con `name = Localizador <IMEI>`, usando la API interna con
     `TRACCAR_BASE_URL` y `TRACCAR_API_TOKEN` sobre la red interna; el cliente
     respeta `TRACCAR_TIMEOUT_MS` si esta presente en el entorno del worker y,
     si no (el Compose actual no pasa la variable), usa 10 000 ms por defecto. Si el equipo ya existe en Traccar con ese
     `uniqueId`, el worker lo reconoce y no lo duplica; `position.deviceId` no se
     usa como identidad. El panel sigue siendo interno y solo se usa para
     diagnostico por tunel.
5. Datos de Geokontrol:
   - usuarios `administrador`, `supervisor` y `dueño` creados (con cambio de
     contrasena aplicado);
   - en administracion de seguimiento: centro de distribucion (`dist_center_lat/lng`),
     geocerca del corralon, `corralon_expected_arrival` (hora de cierre de jornada,
     default 20:00), `deviceCityRadiusKm` (default 100), parametros de corredor/parada
     y `device_gate_phase = fase_1`;
   - unidades activas con codigo y placa en el catalogo; ordenes/pedidos y viaje
     planeable con ruta planeada vigente (E02/E09) y geocercas de corredor/paradas.

## 3. Instalacion y verificacion de al menos 1 unidad FMC130

Seguir `hoja-de-instalacion.md` para **al menos 1 unidad FMC130 instalada y verificada**:

1. En `/dispositivos`, alta por lote escaneando IMEI e ICCID (captura manual solo con
   confirmacion y marca de excepcion), variante MCIB0 y etiqueta confirmadas,
   firmware y estado de SIM registrados. Las filas rechazadas no se instalan ni se
   registran en Traccar; cada fila aceptada queda activa con sincronizacion
   `pendiente` y el worker la registra automaticamente en Traccar en el siguiente
   ciclo de 60 s, sin alta manual en el panel.
2. Vincular cada localizador a su unidad activa.
3. Configurar el FMC130 segun la hoja (servidor/puerto de Traccar, APN de la SIM,
   reporte en movimiento 60 s, detenido 300 s, cambio de ignicion como evento, hora
   UTC en el equipo).
4. Comprobar en inventario/ficha (columna y seccion `Sincronizacion con Traccar`) o
   por API (`GET /api/v1/devices/:id`, campo `traccarSync`) que el estado sea
   `registrado` antes de verificar. Si esta `pendiente` o `error`, revisar la
   configuracion del worker, sus logs (`devices_traccar_sync_*`) y `lastError`; no
   dar de alta el equipo manualmente en el panel de Traccar. El alta en Geokontrol
   no se revierte: el localizador sigue activo aunque la sincronizacion falle.
5. Completar la verificacion en sitio en `/dispositivos/verificacion/:deviceId`:
   pasos 1, 2, 4 y 5 evaluados por el backend; capturar/leer voltaje y firmware en
   el paso 3; subir fotos obligatorias de montaje y fusible; firmar solo con los
   cinco pasos y las dos fotos.
6. Registrar la revision del mismo dia por una segunda persona distinta (sin
   defectos sin corregir; si hay defecto, registrar su correccion).
7. Comprobar la costura de telemetria E05: primer punto real en Geokontrol con
   `devices.last_seen_at`, `last_point_at`, ignorando `valid=false`; en la ficha,
   voltaje y firmware del ultimo reporte. OQ-E07-3: si `attributes.power` o
   `attributes.softwareVersion` no llegan con esos nombres en la version fijada de
   Traccar, corregir el mapeo aditivo de E05 antes de capturar y registrar el
   hallazgo; no se cuarentena el punto por atributos ausentes.

Para capturar el fixture basta **al menos 1 unidad FMC130 instalada y verificada** con
un viaje real cerrado completo; no hace falta instalar 10 unidades ni esperar a que la
puerta Fase 1 este abierta (decision del dueno del 2026-12-25).

La puerta Fase 1 (hoja, seccion 7) sigue siendo la compuerta operativa de escalamiento
para abrir la puerta entre fases y escalar la flota; se muestra como informacion
operativa y no bloquea la captura. Requiere las tres senales en verde:

- unidades reportando en 24 h: 10 de 10 unidades de la cohorte estable (primeras 10
  unidades distintas vinculadas), o >= 95 % desde Fase 2+;
- veredicto de continuidad: todos los viajes no excluidos de la tanda con veredicto
  `completo` (leido de `trip_verdicts` de E05, sin recalcular);
- defectos de instalacion: <= 1 de 10 unidades corregidas en la revision del mismo dia.

Con 1 unidad verificada la puerta puede quedar cerrada; la exportacion se permite con
la puerta abierta o cerrada mientras exista un viaje elegible. `fase_2_plus` queda
deshabilitada en administracion hasta cerrar OQ-E07-2 (definicion de la tanda Fase 2+);
para esta captura la fase es `fase_1`.

**Nota FMC003 (decision del dueno, 2026-12-25):** el soporte de localizadores
Teltonika FMC003-MCIB0 (historia `E07-S6`, borrador) no cambia la compuerta actual ni
esta captura: la Fase 1 y la traza real se siguen capturando con FMC130 (una unidad
instalada y verificada + viaje real cerrado completo), y no se mezclan modelos en la
cohorte de Fase 1. FMC003 se habilita para vehiculos candidatos despues de la puerta
Fase 1; su prueba de humo real de `OQ-E07-3` (`attributes.power` en voltios,
`softwareVersion` e ignicion configurada) se hace al recibir el primer FMC003 y no
bloquea construir con datos sembrados.

## 4. Captura del viaje real

**Pre-flight obligatorio antes de salir:** en administración de seguimiento, confirmar que el centro de distribución, la geocerca del Corralón y su radio corresponden al sitio real (no dejar coordenadas de prueba desfasadas). Si la geocerca estaba desactualizada durante el viaje, el cierre automático por regreso al corralón no se dispara: el supervisor puede cerrar el viaje manualmente y E05 evaluará el veredicto con la cobertura y ruta vigente; corregir la geocerca antes del siguiente viaje. La lección quedó registrada en la retrospectiva de E07 (H-04).

1. Operar un viaje real de una unidad FMC130 instalada y verificada (al menos 1):
   salida del corralon, paradas/entregas de la ruta planeada y regreso al corralon.
2. Confirmar que el viaje quedo `cerrado` (automatico por regreso al corralon o
   cierre manual del supervisor) y con veredicto `completo` en E05. Si el viaje
   sigue abierto o el veredicto es `incompleto`/`excluido`, no es elegible.
3. Abrir `/dispositivos/puerta-fase-1` con el supervisor:
   - revisar el semaforo y el estado de la captura (`pendiente`);
   - elegir el viaje en la lista de elegibles (solo aparecen cerrados, con veredicto
     evaluado completo y ruta planeada vigente);
   - pulsar **Exportar fixture** y descargar el archivo
     `traza-real-V<tripNumber>-v1.json`.
   La exportacion se permite con la puerta abierta o cerrada; cada exportacion o
   reexportacion queda registrada con viaje, autor, hora y huella.
4. Guardar el archivo **byte a byte como se descargo** en el repositorio:
   `packages/analysis/test/fixtures/e07/traza-real-V<tripNumber>-v1.json`.
   No editarlo a mano: la huella registrada en `device_fixture_exports` debe ser la
   del archivo que consume E08.

## 5. Verificacion y cierre

Criterio de cierre: fixture real de un viaje cerrado completo guardado en el
repositorio y suite de E08 en verde.

1. Correr la suite condicional de E08 y la suite completa de API contra PostgreSQL
   desechable en el puerto 55432:

   ```bash
   docker run -d --rm --name gktest-pg \
     -e POSTGRES_USER=geokontrol \
     -e POSTGRES_PASSWORD=change_me_local_dev_password \
     -e POSTGRES_DB=gktest -p 55432:5432 postgres:18-alpine
   $env:TEST_DATABASE_URL='postgres://geokontrol:change_me_local_dev_password@localhost:55432/gktest?sslmode=disable'
   pnpm --filter @geokontrol/api test
   docker rm -f gktest-pg
   ```

   Con el fixture presente, `e08-analysis-trace-fixture.test.ts` ya no se omite:
   siembra la base con la traza real y calcula el resumen materializado de E08 de
   punta a punta. La suite debe pasar completa, sin la prueba condicional omitida.
2. Confirmar que el fixture conserva el viaje real (no se reemplazo por un archivo
   sintetico) y que `pnpm -r typecheck` y `pnpm build` siguen limpios.
3. Commitear el fixture y la evidencia de la corrida en `main`.
4. Cerrar en el tablero `E07-S4` (7.4) y `E08-S1` (8.1) en `done`; cerrar las epicas
   `epic-dispositivos` y `epic-planeado-contra-real` cuando corresponda y ejecutar
   sus retrospectivas. Actualizar `deferred-work.md` retirando la compuerta de
   captura real ya cumplida (las demas OQ siguen su curso).

## 6. Solucion de problemas

| Sintoma | Revisar |
| --- | --- |
| No llegan puntos a Geokontrol | `TRACCAR_TELONIKA_PORT` alcanzable desde el equipo; APN/SIM; IMEI registrado en Traccar con `uniqueId`; reenvio a `http://api:3000/api/v1/internal/telemetry/positions` con `X-Internal-Token`; logs de `traccar`/`api`; estado de ingesta (`GET /api/v1/telemetry/ingest/status`) y cuarentena por IMEI sin unidad resuelta |
| El worker no barre | `TRACCAR_BASE_URL=http://traccar:8082` y `TRACCAR_API_TOKEN` no vacios; logs del worker |
| Localizador en `pendiente` en Traccar | Sin intento o fallo reintentable (red, timeout, `429`, `5xx`) o falta `TRACCAR_BASE_URL`/`TRACCAR_API_TOKEN` (`lastError` empieza por `TRACCAR_NOT_CONFIGURED`); revisar configuracion del worker y logs `devices_traccar_sync_config_missing` / `devices_traccar_sync_finished`; el worker reintenta cada 60 s sin boton manual y el alta sigue activa; si el localizador esta inactivo, el worker ya no lo reintenta y su dispositivo no se borra de Traccar |
| Localizador en `error` en Traccar | Respuesta `4xx`/`401` de Traccar, duplicado (`TRACCAR_DUPLICATE_UNIQUE_ID`, no crea ni borra) o conflicto `409` sin resolver (`TRACCAR_CONFLICT_UNRESOLVED`); revisar logs `devices_traccar_sync_finished`/`failed`, token y estado del equipo en Traccar por tunel de diagnostico; se reintenta automaticamente cada 60 s y no se borra nada en Traccar |
| Senal de unidades reportando en rojo | `unit_reporting.last_seen_at` y `devices.last_seen_at` dentro de 24 h; equipo activo vinculado a unidad activa; la refaccion sin unidad activa no cuenta |
| Senal de continuidad en rojo | viajes de la cohorte con veredicto `incompleto`/`excluido`/pendiente; solo `completo` cuenta; los excluidos no cuentan |
| Senal de defectos en rojo | mas de 1 unidad corregida en la revision del mismo dia (defectos en `device_reviews`/`device_review_defects`) |
| No aparecen viajes elegibles o exportacion 409 `DEVICE_TRIP_NOT_ELIGIBLE` | viaje cerrado, veredicto `completo` evaluado, ruta planeada con `is_current = true` y relojes de viaje presentes |
| Voltaje o firmware nulos en la ficha | OQ-E07-3: confirmar nombres de atributos en el reporte real de Traccar y ajustar el mapeo aditivo de E05; `telemetry_points.voltage_v` y `devices.last_reported_firmware*` deben poblarse por `origin_time` |
