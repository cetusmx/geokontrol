---
type: story
title: "Corralón y parámetros del seguimiento con alta y edición"
refined: true
hitl: false
risk: medium
okrs: [OKR-3]
invariants: [INV-9, INV-15]
context:
  - "_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo.md"
  - "_bmad-output/initiative-geokontrol/tickets/epic-catalogos-operativos/epic-catalogos-operativos.md"
  - "infra/migrations/202612110004_telemetry_geofences_alerts.sql"
  - "infra/migrations/202612110006_telemetry_settings.sql"
after: []
---

# Corralón y parámetros del seguimiento con alta y edición

## Description

La administración de E09 cerró sin la geocerca del corralón ni los seis parámetros del seguimiento, que solo existen sembrados por migración o editables por SQL. El administrador debe poder crear y editar la geocerca y los parámetros, con autor y hora, para que una instalación configurada después de migrar mida `KR-3.2` y cierre viajes sola.

## Requirements

- **REQ-01 — Alta y edición del corralón:** WHEN el administrador guarda la geocerca del corralón —pin, radio y nombre—, el sistema shall persistirla con autor y hora, aceptar un solo corralón activo y rechazar el pin fuera de rango.
- **REQ-02 — Siembra al configurar el centro:** IF se guarda el centro de distribución y no existe geocerca de corralón, THEN el sistema shall crearla con el radio por defecto, sin depender de la migración.
- **REQ-03 — Parámetros editables:** WHEN el administrador guarda ancho del corredor, radio de parada, hora y tolerancia del corralón, cobertura mínima o horas de reconciliación, el sistema shall validar los rangos declarados en `company_settings` y guardar autor y hora.
- **REQ-04 — El pasado no se reescribe:** WHEN cambia un parámetro, el sistema shall no recalcular viajes guardados, veredictos congelados ni rutas planeadas (`INV-9`).
- **REQ-05 — Estado de ingesta honesto:** WHEN se consulta el estado de ingesta, el sistema shall reflejar `corralonConfigured` desde la geocerca vigente, no desde el centro de distribución.
- **REQ-06 — Roles:** solo `administrador` shall editar; `supervisor` y `dueño` shall leer el estado.

## Invariants & Boundaries

- Binding invariants: `INV-9` (métrica incompleta marcada y umbral conservado), `INV-15` (una instalación por empresa, sin columna de empresa).
- Must not change: `closeTrip` ni su predicado de cierre, el índice del único corralón activo (`geofences_active_corralon_uidx`) ni `trip_verdicts`; los rangos `CHECK` existentes son la autoridad. El esquema solo admite la migración aditiva acordada en la Decision del 2026-12-14 (`company_settings.telemetry_settings_updated_by/at` y `geofences.updated_by`, nullable, sin backfill).
- Must not change: el corralón se evalúa solo si existe; sin fila no se inventa uno ni se arranca o cierra por telemetría.
- Must not change: la evidencia histórica de `geofence_events` sobrevive a cualquier edición del pin.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| REQ-01, REQ-02 | Instalación migrada sin corralón; se guarda el centro | Se crea la geocerca; `GET /telemetry/ingest/status` pasa a `corralonConfigured: true` | Integración (PostgreSQL) |
| REQ-01 | Alta manual con radio 5000 y con `(0, 0)` | Se guarda la primera; `400 VALIDATION_ERROR` con `fields.pin` en la segunda | Test API |
| REQ-01, REQ-02 | Segundo corralón activo | Se rechaza; solo uno activo | Integración (PostgreSQL) |
| REQ-03 | Guardar cobertura mínima 0,95 y horas 48 | Se guardan con autor y hora; el siguiente cierre usa 0,95 | Integración (PostgreSQL) |
| REQ-03 | Valor fuera de rango (corredor 50 m, cobertura 1,5) | `400 VALIDATION_ERROR` con el campo | Test negativo |
| REQ-04 | Veredicto congelado; cambiar el umbral | El veredicto guardado conserva su umbral | Integración (PostgreSQL) |
| REQ-05 | Jornada y alerta de corralón tras el alta | Entrada al radio abre `corralon_fuera_de_hora` cuando corresponde | Integración (PostgreSQL) |
| REQ-06 | Edición con rol `supervisor` y con `dueño` | `403 FORBIDDEN`; la lectura del estado sí responde | Test negativo |

Verify: una instalación configurada después de migrar tiene corralón, alerta de corralón, cierre automático y `KR-3.2` medible; y cambiar un parámetro no mueve lo ya guardado.

## References

- source — `_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/epic-seguimiento-en-vivo-retrospective.md`, hallazgo del corralón sin dueño y acción de la tanda
- code — `apps/api/src/admin/company-routes.ts` y `apps/api/src/admin/catalog-routes.ts` (patrón de la administración de E09)
- schema — `infra/migrations/202612110004_telemetry_geofences_alerts.sql` y `202612110006_telemetry_settings.sql`
- contract — `_bmad-output/initiative-geokontrol/tickets/epic-seguimiento-en-vivo/arch-epic-seguimiento-en-vivo/contract.yaml`, grupo `settings`

## Notes

- Origen: el diseño de E05 asignó esta administración a E09 (`arch-epic…md#ad-39`) y E09 cerró sin incluirla; la retrospectiva de E05 lo levantó como hueco funcional.
- Sin este ticket, `E05-REQ-33`, `E05-REQ-51` y `KR-3.2` solo funcionan en una instalación cuyo centro ya existía al migrar.
- Vive en `backlog/` y no en E09 para no reabrir una épica cerrada; el módulo dueño sigue siendo el de catálogos.
- Es el segundo ticket de la tanda de saneamiento; el primero es `story-cierre-automatico-exige-salida`.
- Decision: 2026-12-13 — v1 admite **un solo corralón activo**. En la práctica se van a necesitar varios (patios de apoyo), pero el modelo actual no sabe de qué corralón vuelve cada viaje: el cierre automático acepta la salida de cualquier geocerca de tipo `corralon`. Levantar el límite antes de resolver eso vuelve a abrir el defecto del ticket hermano. La épica de multi-corralón es la dueña de ambas cosas juntas.
- Decision: 2026-12-14 — Se permite **una migración aditiva** (`company_settings.telemetry_settings_updated_by/at` y `geofences.updated_by`, nullable, sin backfill) pese a la regla «sin esquema»: el par genérico `updated_by`/`updated_at` hace que guardar el centro de distribución reescriba el autor y la hora de los parámetros del seguimiento. Además, la cobertura mínima se rechaza en `0` (rango `> 0` y `≤ 1`) porque el veredicto interpreta cualquier valor `≤ 0` como `0,80` y guardarlo sería una mentira silenciosa.

- Decision: 2026-12-14 — cerrado en `done` sobre `7e1ef7f`. Verificación propia: `@geokontrol/api` 280/281 contra PostgreSQL 18 desechable, `@geokontrol/web` 196/196 y `pnpm -r typecheck` limpio. El único rojo es `supports E02-S5 trip life cycle`, el fallo por reloj que antes de ~12:20 locales siempre está (la corrida fue a las 10:39). Revisados el índice único del corralón activo, el rechazo de cobertura 0 con su mínimo de 0.0001, la migración aditiva de auditoría (`202612140001`) y la relectura de `corralonConfigured` desde la geocerca.
- Decision: 2026-12-14 — se acepta cerrar sin pintar el 0 heredado en la tarjeta (mostrar el efectivo 0,80): hoy no existe camino de la aplicación que escriba 0 —solo SQL directo— y la API ya lo rechaza. Queda anotado en `deferred-work.md` junto con la divergencia de que el `CHECK` de la base admite 0 mientras la API no, para alinearlo en una migración futura.
