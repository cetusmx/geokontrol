---
id: 2
type: story
title: "Captura de pedido con pin verificado y primer ETA"
parent: epic-pedido-con-pin-verificado
covers: [E01-REQ-01, E01-REQ-05, E01-REQ-06, E01-REQ-07, E01-REQ-22]
okrs: [OKR-1]
invariants: [INV-11, INV-12, INV-13]
context: [_bmad-output/initiative-geokontrol/ux-system-geokontrol/DESIGN.md, _bmad-output/initiative-geokontrol/tickets/epic-pedido-con-pin-verificado/ux-epic-pedido-con-pin-verificado/EXPERIENCE.md, _bmad-output/initiative-geokontrol/tickets/epic-pedido-con-pin-verificado/ux-epic-pedido-con-pin-verificado/mockups/vendedor-mostrador.html, _bmad-output/initiative-geokontrol/tickets/epic-pedido-con-pin-verificado/arch-epic-pedido-con-pin-verificado/arch-epic-pedido-con-pin-verificado.md, _bmad-output/initiative-geokontrol/tickets/epic-pedido-con-pin-verificado/arch-epic-pedido-con-pin-verificado/contract.yaml]
after: [1]
refined: true
hitl: false
risk: high
---

# Captura de pedido con pin verificado y primer ETA

## Description

Con la sesión de vendedor, el servicio OSRM y el centro de distribución habilitados en la historia 1, el vendedor captura los ocho campos del pedido en `/mostrador`, valida el pin en el backend y guarda el primer ETA en estado `capturado`. Esta historia entrega pedidos capturados y el flujo base de captura para reutilización en la historia 3 y consulta/cancelación en la historia 4.

## Requirements

- **E01-REQ-01 — Captura de campos del pedido:** WHEN el vendedor captura en `/mostrador`, el formulario shall requerir folio, fecha probable vigente, cliente, domicilio, teléfono y horarios, con referencias y observaciones opcionales.
- **E01-REQ-01 — Bloqueo sin centro de distribución:** IF el centro de distribución no está configurado, THEN el sistema shall bloquear la validación de pines y mostrar un aviso al vendedor.
- **E01-REQ-05 — Validación vial en backend:** WHEN el vendedor valida un pin, el backend shall consultar OSRM desde el centro de distribución sin exponer OSRM al navegador (`INV-11`).
- **E01-REQ-05 — Invalidación al mover el pin:** WHEN el vendedor recoloca el pin tras validar, la aplicación web shall invalidar la validación previa antes de permitir guardar.
- **E01-REQ-06 — Rechazo por fuera de cobertura:** IF OSRM responde sin ruta disponible, THEN el sistema shall bloquear el guardado sin crear incidente y permitir editar el pin.
- **E01-REQ-06 — Registro de incidente por falla OSRM:** IF OSRM falla, agota la espera o responde formato inválido, THEN el backend shall bloquear el guardado y registrar un incidente operativo.
- **E01-REQ-07 (OKR-1) — Persistencia única y primer ETA:** WHEN el vendedor guarda con validación `ruta_disponible` propia, el backend shall crear el pedido en `capturado` con pin congelado y primer ETA (`KR-1.1`).
- **E01-REQ-07 — Rechazo de validación alterada o ajena:** IF el identificador de validación no existe, no es enrutable, cambió de origen o difiere en coordenadas, THEN el backend shall rechazar el guardado.
- **E01-REQ-22 (OKR-1) — Registro trazable de captura y fallos:** El sistema shall persistir el primer ETA, el autor de sesión, la hora UTC y el resultado OSRM en cada validación y captura (`KR-1.1`).

## Invariants & Boundaries

- Binding invariants: `INV-11 — Ruteo solo por el backend`, `INV-12 — Pin capturado una vez`, `INV-13 — ETA y alertas en el backend`.
- Must not change: No persistir geometría de ruta como ruta planeada de viaje en `E01` (`INV-10` reservado para `E02`; el trazo mostrado tras `Validar pin` es vista previa vial efímera del 1er ETA para detectar localidades/calles homónimas); no implementar aún autocompletado de clientes previos, entrega conjunta ni pestaña `Pedidos del día`. Antes de existir autocompletado (`E01-S3`), `POST /api/v1/orders` crea filas nuevas en `customers` y `delivery_points` cuando `customerId` y `deliveryPointId` se omiten en la captura.

## Verification

Verify: Un vendedor captura un pedido válido con pin en cobertura y obtiene su primer tiempo estimado; al mover a zona sin cobertura o apagar OSRM, el guardado queda bloqueado y solo la caída registra incidente.

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E01-REQ-01 | Campos obligatorios vacíos tras `trim`, fecha pasada en `APP_TIMEZONE`, teléfono sin dígitos o coords fuera de rango | HTTP `400` con detalle en `fields`, conserva formulario y preserva `validationId` vigente en UI para reintentar sin revalidar | Test API + UI |
| E01-REQ-01 | Centro de distribución ausente en `company_settings` y apertura de `/mostrador` | Mapa inicializa con `DEFAULT_MAP_CENTER` sin error; `validate-pin` devuelve HTTP `409 DISTRIBUTION_CENTER_NOT_CONFIGURED` con alerta en `/mostrador` | Test API + UI |
| E01-REQ-05 | Pin desde `vendedor`, uso de `PlaceAutocompleteElement` (`mx`, ±100 km) y llamada por rol ajeno | Solo `api` llama a OSRM interno (`overview=simplified&geometries=geojson`); al validar `ruta_disponible` devuelve `routeGeometry` efímera para trazar la vista previa y encuadrar con `fitBounds`; elegir sugerencia en Places solo centra/acerca el pin sin habilitar `Guardar`; fallback si Maps no carga; rol ajeno da `403` | Test API + E2E |
| E01-REQ-06 | Pin sin ruta (`NoRoute`/`NoSegment`) vs OSRM detenido, timeout > 3 000 ms, 4xx inesperado o 200 sin rutas | `NoRoute` devuelve `fuera_de_cobertura` con cero incidentes; falla/formato inesperado devuelve `ruteo_no_disponible` y crea 1 fila en `operational_incidents` (nunca `500`) | Test integración OSRM |
| E01-REQ-07, E01-REQ-22 (OKR-1) | `POST /orders` con `validationId` válido (`NUMERIC(9,6)`, `<= 1e-6`), validación ajena, centro cambiado o intento no enrutable | Válido crea `orders` (`capturado`, `initial_eta_seconds`, `dist_center` snapshot) + `order_audit_events`; rechaza con `422 VALIDATION_NOT_FOUND` / `VALIDATION_NOT_ROUTABLE` / `VALIDATION_COORDS_MISMATCH`; `osrm_validations` registra todos los intentos | Test transaccional API |

## References

- parent — _bmad-output/initiative-geokontrol/tickets/epic-pedido-con-pin-verificado/epic-pedido-con-pin-verificado.md, section Requirements
- design — _bmad-output/initiative-geokontrol/ux-system-geokontrol/DESIGN.md#components
- design — _bmad-output/initiative-geokontrol/tickets/epic-pedido-con-pin-verificado/ux-epic-pedido-con-pin-verificado/EXPERIENCE.md#e01-uj-1--vendedor-captura-pedido-y-reutiliza-o-ajusta-pin-verificado
- design — _bmad-output/initiative-geokontrol/tickets/epic-pedido-con-pin-verificado/ux-epic-pedido-con-pin-verificado/mockups/vendedor-mostrador.html
- architecture — _bmad-output/initiative-geokontrol/tickets/epic-pedido-con-pin-verificado/arch-epic-pedido-con-pin-verificado/arch-epic-pedido-con-pin-verificado.md#validación-osrm-y-parámetros-de-google-maps-e01-s2-e01-s3
- architecture — _bmad-output/initiative-geokontrol/tickets/epic-pedido-con-pin-verificado/arch-epic-pedido-con-pin-verificado/arch-epic-pedido-con-pin-verificado.md#ad-17--parámetros-de-enganche-vial-osrm-para-zonas-con-poblados-y-caminos-sin-mapear
- architecture — _bmad-output/initiative-geokontrol/tickets/epic-pedido-con-pin-verificado/arch-epic-pedido-con-pin-verificado/arch-epic-pedido-con-pin-verificado.md#ad-18--validación-osrm-vinculada-por-identificador-antes-de-persistir-el-pedido
- architecture — _bmad-output/initiative-geokontrol/tickets/epic-pedido-con-pin-verificado/arch-epic-pedido-con-pin-verificado/arch-epic-pedido-con-pin-verificado.md#ad-19--google-maps-platform-con-placeautocompleteelement-solo-como-ayuda-visual-de-posicionamiento
- architecture — _bmad-output/initiative-geokontrol/tickets/epic-pedido-con-pin-verificado/arch-epic-pedido-con-pin-verificado/contract.yaml

## Notes

- Verificación extra por riesgo alto: probar que, ante dos peticiones concurrentes de `POST /api/v1/orders` con el mismo `validationId` o con coordenadas desplazadas más allá de `1e-6` grados respecto a `osrm_validations`, el backend rechaza el guardado duplicado (`409 VALIDATION_ALREADY_USED`) o alterado sin crear pedidos huérfanos, y que la UI deshabilita `Guardar` mientras la petición está en curso.
