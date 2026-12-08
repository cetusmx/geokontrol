---
id: 1
type: story
title: "Sesión segura, cuentas y centro de distribución"
parent: epic-pedido-con-pin-verificado
covers: [E01-REQ-16, E01-REQ-17, E01-REQ-18, E01-REQ-19, E01-REQ-20, E01-REQ-21]
invariants: [INV-15]
context: [_bmad-output/initiative-geokontrol/ux-system-geokontrol/DESIGN.md, _bmad-output/initiative-geokontrol/tickets/epic-pedido-con-pin-verificado/ux-epic-pedido-con-pin-verificado/EXPERIENCE.md, _bmad-output/initiative-geokontrol/tickets/epic-pedido-con-pin-verificado/ux-epic-pedido-con-pin-verificado/mockups/login-cambio-password.html, _bmad-output/initiative-geokontrol/tickets/epic-pedido-con-pin-verificado/ux-epic-pedido-con-pin-verificado/mockups/admin-consola.html, _bmad-output/initiative-geokontrol/tickets/epic-pedido-con-pin-verificado/arch-epic-pedido-con-pin-verificado/arch-epic-pedido-con-pin-verificado.md, _bmad-output/initiative-geokontrol/tickets/epic-pedido-con-pin-verificado/arch-epic-pedido-con-pin-verificado/contract.yaml]
after: []
refined: true
hitl: true
risk: high
---

# Sesión segura, cuentas y centro de distribución

## Description

Sobre la semilla del monorepo, PostgreSQL, OSRM y Google Maps, esta historia entrega la gestión de cuentas, empresa y centro de distribución más shells mínimos en `/mostrador`, `/despacho` y `/analisis`. Requiere aprovisionar Google Maps, construir el extracto OSRM y sembrar el primer administrador por CLI.

## Prerrequisitos (HITL)

1. Configurar variables de entorno (incluyendo centro inicial del mapa por defecto antes de fijar el centro de distribución) y API key de Google Maps Platform con Maps JavaScript API y Places API (New) habilitadas.
2. Ejecutar `osrm-build-extract.sh` y levantar los servicios Docker Compose (`postgres` y `osrm` sin puertos públicos).
3. Ejecutar las migraciones `dbmate up` y sembrar el primer `administrador` mediante `seed-admin` por CLI.
4. Iniciar sesión, completar el cambio obligatorio de clave y fijar el pin del centro de distribución en `/admin/empresa`.

## Requirements

### Sesión y autenticación

- **E01-REQ-16 — Autenticación con sesión opaca:** WHEN un usuario inicia sesión válida, el backend shall emitir cookie `HttpOnly` (`SameSite=Lax`) con expiración de 12 horas y tope de 7 días.
- **E01-REQ-16 — Rechazo de credenciales o cuenta inactiva:** IF las credenciales fallan o la cuenta pasa a inactiva durante el acceso, THEN el backend shall rechazar la sesión.
- **E01-REQ-16 — Cierre explícito de sesión:** WHEN el usuario cierra sesión, el backend shall revocar su sesión opaca en PostgreSQL y limpiar la cookie.

### Permisos y rutas por rol

- **E01-REQ-17 — Aislamiento de permisos por rol:** El backend shall restringir las rutas administrativas al rol `administrador` y rechazar otros roles.
- **E01-REQ-17 — Redirección por rol y sesión:** WHEN un usuario sin sesión o fuera de rol abre una ruta protegida, la aplicación web shall redirigirlo a `/login` o su vista inicial.

### Empresa y centro de distribución

- **E01-REQ-18 — Consulta previa a configuración inicial:** WHEN el administrador consulta la empresa antes de la primera carga, el backend shall devolver un objeto de configuración vacío válido.
- **E01-REQ-18 — Configuración de empresa y centro:** WHEN el administrador guarda los datos de la empresa y el pin del centro de distribución, el sistema shall persistirlos sin alterar pedidos previos.

### Gestión de cuentas y seguridad

- **E01-REQ-19 — Sembrado inicial por CLI:** El sistema shall sembrar la primera cuenta con rol `administrador` mediante comando CLI sin duplicarla en re-ejecuciones.
- **E01-REQ-19 — Alta de cuentas por rol:** WHEN el administrador crea una cuenta con contraseña válida, el backend shall registrarla con `username` único y rol fijo.
- **E01-REQ-19 — Rechazo de usuario duplicado:** IF el `username` ya existe, THEN el backend shall rechazar el alta de la cuenta con error de conflicto.
- **E01-REQ-20 — Resguardo del último administrador activo:** IF el administrador intenta desactivar o degradar al último administrador activo, THEN el backend shall rechazar la operación con error de conflicto.
- **E01-REQ-21 — Revocación inmediata por cambio administrativo:** WHEN el administrador desactiva una cuenta, cambia su rol o emite clave temporal, el backend shall revocar las sesiones activas de esa cuenta.
- **E01-REQ-21 — Bloqueo de API con clave temporal:** WHILE una cuenta requiere cambio obligatorio de contraseña, el backend shall bloquear toda ruta operativa o administrativa ajena al cambio de clave.
- **E01-REQ-21 — Cambio obligatorio de clave temporal:** WHEN el usuario guarda una contraseña de al menos 10 caracteres distinta de la temporal, el sistema shall habilitar sus rutas y revocar sesiones previas.

## Invariants & Boundaries

- Binding invariants: `INV-15 — Aislamiento por empresa`.
- Must not change: Instalación única por empresa sin columna `empresa_id`; no habilitar aún captura de pedidos, despacho ni análisis operativo (`/mostrador`, `/despacho` y `/analisis` exponen solo un shell mínimo autenticado con botón de cierre de sesión); las migraciones `dbmate` deben ser reversibles (`up`/`down`) y `api` no debe arrancar con migraciones pendientes.

## Verification

Verify: Tras sembrar el administrador por CLI y cambiar la clave temporal, crea un vendedor, confirma que el vendedor no accede a administración, verifica revocación de sesión al desactivar/resetear, valida el resguardo del último administrador y fija el pin del centro de distribución.

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E01-REQ-16 | Login válido (insensible a mayúsculas en `username`), renovación `12h`/`7d` y `POST /auth/logout` | Sesión activa en PostgreSQL con cookie `HttpOnly` `SameSite=Lax`, tope estricto en `max_expires_at` (`7d`), y cookie limpia + `401` tras logout | Test API integración |
| E01-REQ-16 | Contraseña errónea, cuenta inactiva o baja concurrente durante `scrypt` | HTTP `401` sin crear sesión (`INSERT ... WHERE status = 'active'`) y mensaje de error en `/login` | Test concurrencia API |
| E01-REQ-17 | Visitante anónimo, `401` en sesión abierta y cuentas `vendedor`/`supervisor`/`dueno` en rutas admin | Anónimo y `401` redirigen a `/login`; API admin da `403`; web lleva a `/mostrador`, `/despacho` o `/analisis` (shell con cierre de sesión) | Test API + E2E |
| E01-REQ-18 | `GET /admin/company` antes del primer `PUT` y `PUT /admin/company` con `legalName`, `tradeName`, `addressText` y coords válidas | `GET` inicial devuelve DTO vacío `200`; mapa usa centro por env var; `PUT` persiste rangos `[-90,90]`/`[-180,180]` sin alterar snapshots previos | Test API + UI |
| E01-REQ-19 | `dbmate up/down`, `seed-admin` repetido, alta válida, contraseña < 10 chars y `username` duplicado | Migraciones reversibles; `seed-admin` idempotente sin filtrar claves; < 10 chars da `400 PASSWORD_POLICY_VIOLATION`; duplicado da `409`; OSRM sin puertos públicos | Test CLI/Compose + API |
| E01-REQ-20 | Intento concurrente o directo de desactivar/cambiar rol al último admin activo | HTTP `409 LAST_ACTIVE_ADMIN_PROTECTED`; la cuenta permanece activa y con rol `administrador` | Test concurrencia API |
| E01-REQ-21 | Baja, cambio de rol, reset temporal y acceso con `must_change_password=true` antes/después de `/cambiar-clave` | Sesiones previas dan `401`; rutas ajenas a `/auth/{me,change-password,logout}` dan `403 PASSWORD_CHANGE_REQUIRED`; exige `currentPassword`, `>= 10` chars y distinta de la temporal | Test integración API/UI |

## References

- parent — _bmad-output/initiative-geokontrol/tickets/epic-pedido-con-pin-verificado/epic-pedido-con-pin-verificado.md, section Requirements
- design — _bmad-output/initiative-geokontrol/ux-system-geokontrol/DESIGN.md#layout--spacing
- design — _bmad-output/initiative-geokontrol/tickets/epic-pedido-con-pin-verificado/ux-epic-pedido-con-pin-verificado/EXPERIENCE.md#e01-uj-5--administrador-configura-cuentas-empresa-y-centro-de-distribución
- design — _bmad-output/initiative-geokontrol/tickets/epic-pedido-con-pin-verificado/ux-epic-pedido-con-pin-verificado/mockups/login-cambio-password.html
- design — _bmad-output/initiative-geokontrol/tickets/epic-pedido-con-pin-verificado/ux-epic-pedido-con-pin-verificado/mockups/admin-consola.html
- architecture — _bmad-output/initiative-geokontrol/tickets/epic-pedido-con-pin-verificado/arch-epic-pedido-con-pin-verificado/arch-epic-pedido-con-pin-verificado.md#autenticación-cuentas-y-empresa-e01-s1
- architecture — _bmad-output/initiative-geokontrol/tickets/epic-pedido-con-pin-verificado/arch-epic-pedido-con-pin-verificado/arch-epic-pedido-con-pin-verificado.md#ad-15--semilla-typescript-con-fastify-pg-y-migraciones-sql-puras-con-dbmate
- architecture — _bmad-output/initiative-geokontrol/tickets/epic-pedido-con-pin-verificado/arch-epic-pedido-con-pin-verificado/contract.yaml

## Notes

- Verificación extra por riesgo alto: prueba automatizada de concurrencia (`SELECT ... FOR UPDATE`) garantizando que dos peticiones simultáneas sobre el último administrador activo nunca dejen la instalación sin administrador, más verificación de aislamiento de red comprobando que `osrm` no responde fuera de la red interna de Compose.
